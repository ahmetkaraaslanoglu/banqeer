//! Import and export commands (`ipc-contracts.md#import-and-export`):
//! cURL (task 0012), collection files (task 0013), Postman collections
//! (task 0033, ADR-0018), and OpenAPI documents (task 0034, ADR-0019).
//!
//! Never log commands, drafts, file paths, or file contents.

use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};

use sqlx::SqlitePool;
use tauri::State;

use crate::codecs::collection::{self, CollectionFile};
use crate::codecs::curl;
use crate::codecs::openapi::{self, ExportFormat};
use crate::codecs::postman;
use crate::db;
use crate::error::{AppError, ErrorCode};
use crate::http::body_store::PART_SUFFIX;
use crate::models::collection::CollectionTree;
use crate::models::curl::CurlImport;
use crate::models::environment::{Environment, EnvironmentVariable};
use crate::models::openapi::{OpenApiExport, OpenApiImport};
use crate::models::postman::PostmanImport;
use crate::models::request::RequestDraft;
use crate::state::AppState;
use crate::variables::resolve_draft;

/// `curl_import`: a draft and warnings from a pasted cURL command.
#[tauri::command]
pub fn curl_import(command: String) -> Result<CurlImport, AppError> {
    curl::import(&command)
}

/// `curl_export`: the draft as a cURL command, optionally with the
/// variables of `environmentId` resolved.
#[tauri::command]
pub async fn curl_export(
    state: State<'_, AppState>,
    request: RequestDraft,
    environment_id: Option<String>,
    resolve_variables: bool,
) -> Result<String, AppError> {
    export_curl(
        &state.db(),
        &request,
        environment_id.as_deref(),
        resolve_variables,
    )
    .await
}

/// The logic of `curl_export`, testable without Tauri.
pub async fn export_curl(
    pool: &SqlitePool,
    request: &RequestDraft,
    environment_id: Option<&str>,
    resolve_variables: bool,
) -> Result<String, AppError> {
    if !resolve_variables {
        return Ok(curl::export(request));
    }
    let variables = db::environments::load_variables(pool, environment_id).await?;
    Ok(curl::export(&resolve_draft(request, &variables).value))
}

/// Largest collection file `collection_import` reads.
pub const MAX_COLLECTION_FILE_BYTES: u64 = 50 * 1024 * 1024;

/// `collection_export`: writes collection `collectionId` to `filePath`.
#[tauri::command]
pub async fn collection_export(
    state: State<'_, AppState>,
    collection_id: String,
    file_path: String,
) -> Result<(), AppError> {
    export_collection_file(&state.db(), &collection_id, PathBuf::from(file_path)).await
}

/// `collection_import`: reads `filePath` into a new collection.
#[tauri::command]
pub async fn collection_import(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<CollectionTree, AppError> {
    import_collection_file(&state.db(), PathBuf::from(file_path)).await
}

fn invalid_path() -> AppError {
    AppError::validation("filePath", "Choose a file on this computer.")
}

fn interrupted() -> AppError {
    AppError::internal("The collection file operation failed unexpectedly.")
}

/// The logic of `collection_export`, testable without Tauri. Writes through
/// a part file and a rename, so the chosen path never holds half a file.
pub async fn export_collection_file(
    pool: &SqlitePool,
    collection_id: &str,
    target: PathBuf,
) -> Result<(), AppError> {
    let file_name = export_target(&target)?;
    let file = db::collection_files::export_collection(pool, collection_id).await?;
    let bytes = collection::encode(&CollectionFile::new(file))?;
    write_through_part(target, file_name, bytes).await
}

/// Writes `bytes` to `<target>.banqeer-part`, then renames it to `target`, so
/// the chosen path never holds half a file.
async fn write_through_part(
    target: PathBuf,
    file_name: OsString,
    bytes: Vec<u8>,
) -> Result<(), AppError> {
    tokio::task::spawn_blocking(move || {
        let mut part_name = file_name;
        part_name.push(PART_SUFFIX);
        let part = target.with_file_name(part_name);
        let written = std::fs::write(&part, &bytes).and_then(|()| std::fs::rename(&part, &target));
        if written.is_err() {
            let _ = std::fs::remove_file(&part);
            return Err(AppError::new(
                ErrorCode::Io,
                "The collection file could not be saved.",
            ));
        }
        Ok(())
    })
    .await
    .map_err(|_| interrupted())?
}

/// Checks an export target: absolute, with a file name.
fn export_target(target: &Path) -> Result<OsString, AppError> {
    let Some(file_name) = target.file_name().map(OsString::from) else {
        return Err(invalid_path());
    };
    if !target.is_absolute() {
        return Err(invalid_path());
    }
    Ok(file_name)
}

/// `postman_export`: writes collection `collectionId` to `filePath` as a
/// Postman v2.1 collection (ADR-0018).
#[tauri::command]
pub async fn postman_export(
    state: State<'_, AppState>,
    collection_id: String,
    file_path: String,
) -> Result<(), AppError> {
    export_postman_file(&state.db(), &collection_id, PathBuf::from(file_path)).await
}

/// `postman_import`: reads a Postman collection at `filePath` into a new
/// collection, with notes about what was skipped (ADR-0018).
#[tauri::command]
pub async fn postman_import(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<PostmanImport, AppError> {
    import_postman_file(&state.db(), PathBuf::from(file_path)).await
}

/// The logic of `postman_export`, testable without Tauri.
pub async fn export_postman_file(
    pool: &SqlitePool,
    collection_id: &str,
    target: PathBuf,
) -> Result<(), AppError> {
    let file_name = export_target(&target)?;
    let file = db::collection_files::export_collection(pool, collection_id).await?;
    let bytes = postman::encode(&file)?;
    write_through_part(target, file_name, bytes).await
}

/// The logic of `postman_import`, testable without Tauri.
pub async fn import_postman_file(
    pool: &SqlitePool,
    source: PathBuf,
) -> Result<PostmanImport, AppError> {
    if !source.is_absolute() {
        return Err(invalid_path());
    }
    let bytes = tokio::task::spawn_blocking(move || read_limited(&source))
        .await
        .map_err(|_| interrupted())??;
    let decoded = postman::decode(&bytes)?;
    let collection = db::collection_files::import_collection(pool, &decoded.collection).await?;
    Ok(PostmanImport {
        collection,
        warnings: decoded.warnings,
    })
}

/// `openapi_import`: reads an OpenAPI 3 document (JSON or YAML) at
/// `filePath` into a new collection plus an environment with `baseUrl`.
#[tauri::command]
pub async fn openapi_import(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<OpenApiImport, AppError> {
    import_openapi_file(&state.db(), PathBuf::from(file_path)).await
}

/// `openapi_export`: writes collection `collectionId` to `filePath` as an
/// OpenAPI 3.0.3 document (`.json` → JSON, otherwise YAML).
#[tauri::command]
pub async fn openapi_export(
    state: State<'_, AppState>,
    collection_id: String,
    file_path: String,
) -> Result<OpenApiExport, AppError> {
    export_openapi_file(&state.db(), &collection_id, PathBuf::from(file_path)).await
}

/// `name`, or `name 2`, `name 3`, … if an ungrouped environment has it.
fn free_environment_name(name: &str, taken: &[String]) -> String {
    if !taken.iter().any(|existing| existing == name) {
        return name.to_owned();
    }
    (2..)
        .map(|n| format!("{name} {n}"))
        .find(|candidate| !taken.iter().any(|existing| existing == candidate))
        .unwrap_or_else(|| name.to_owned())
}

/// The logic of `openapi_import`, testable without Tauri.
pub async fn import_openapi_file(
    pool: &SqlitePool,
    source: PathBuf,
) -> Result<OpenApiImport, AppError> {
    if !source.is_absolute() {
        return Err(invalid_path());
    }
    let bytes = tokio::task::spawn_blocking(move || read_limited(&source))
        .await
        .map_err(|_| interrupted())??;
    let decoded = openapi::decode(&bytes)?;
    let collection = db::collection_files::import_collection(pool, &decoded.collection).await?;

    let mut warnings = decoded.warnings;
    let taken: Vec<String> = db::environments::list(pool)
        .await?
        .into_iter()
        .filter(|environment| environment.group_id.is_none())
        .map(|environment| environment.name)
        .collect();
    let environment = Environment {
        id: None,
        group_id: None,
        name: free_environment_name(&decoded.environment_name, &taken),
        is_active: false,
        variables: vec![EnvironmentVariable {
            id: None,
            key: openapi::BASE_URL_VARIABLE.to_owned(),
            value: decoded.base_url,
            is_secret: false,
            enabled: true,
        }],
    };
    // The collection is already stored; a failed environment is reported,
    // not undone.
    let environment = match db::environments::save(pool, &environment).await {
        Ok(saved) => Some(saved),
        Err(_) => {
            warnings.push("the environment could not be created".to_owned());
            None
        }
    };
    Ok(OpenApiImport {
        collection,
        environment,
        warnings,
    })
}

/// Non-secret, enabled variable values of the active environment (its
/// group's first), used as OpenAPI server defaults.
async fn active_public_values(pool: &SqlitePool) -> Result<HashMap<String, String>, AppError> {
    let environments = db::environments::list(pool).await?;
    let Some(active) = environments
        .into_iter()
        .find(|environment| environment.is_active)
    else {
        return Ok(HashMap::new());
    };
    let mut values = HashMap::new();
    if let Some(group_id) = &active.group_id {
        let groups = db::environments::list_groups(pool).await?;
        if let Some(group) = groups
            .into_iter()
            .find(|group| group.id.as_deref() == Some(group_id))
        {
            for variable in group.variables {
                if variable.enabled && !variable.is_secret {
                    values.insert(variable.key, variable.value);
                }
            }
        }
    }
    for variable in active.variables {
        if variable.enabled && !variable.is_secret {
            values.insert(variable.key, variable.value);
        }
    }
    Ok(values)
}

/// The logic of `openapi_export`, testable without Tauri.
pub async fn export_openapi_file(
    pool: &SqlitePool,
    collection_id: &str,
    target: PathBuf,
) -> Result<OpenApiExport, AppError> {
    let file_name = export_target(&target)?;
    let file = db::collection_files::export_collection(pool, collection_id).await?;
    let format = ExportFormat::for_file_name(&file_name.to_string_lossy());
    let values = active_public_values(pool).await?;
    let encoded = openapi::encode(&file, format, &values)?;
    write_through_part(target, file_name, encoded.bytes).await?;
    Ok(OpenApiExport {
        warnings: encoded.warnings,
    })
}

/// The logic of `collection_import`, testable without Tauri.
pub async fn import_collection_file(
    pool: &SqlitePool,
    source: PathBuf,
) -> Result<CollectionTree, AppError> {
    if !source.is_absolute() {
        return Err(invalid_path());
    }
    let bytes = tokio::task::spawn_blocking(move || read_limited(&source))
        .await
        .map_err(|_| interrupted())??;
    let file = collection::decode(&bytes)?;
    db::collection_files::import_collection(pool, &file).await
}

fn read_limited(source: &Path) -> Result<Vec<u8>, AppError> {
    let unreadable = || AppError::new(ErrorCode::Io, "The collection file could not be read.");
    let metadata = std::fs::metadata(source).map_err(|_| unreadable())?;
    if !metadata.is_file() {
        return Err(unreadable());
    }
    if metadata.len() > MAX_COLLECTION_FILE_BYTES {
        return Err(AppError::validation(
            "filePath",
            "The collection file is too large.",
        ));
    }
    std::fs::read(source).map_err(|_| unreadable())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_pool;
    use crate::error::ErrorCode;
    use crate::models::environment::{Environment, EnvironmentVariable};
    use crate::models::request::HttpMethod;

    fn request() -> RequestDraft {
        RequestDraft {
            method: HttpMethod::Get,
            url: "{{base}}/x".to_owned(),
            ..RequestDraft::default()
        }
    }

    #[tokio::test]
    async fn exports_with_and_without_resolution() {
        let pool = test_pool().await;
        let saved = db::environments::save(
            &pool,
            &Environment {
                id: None,
                group_id: None,
                name: "Dev".into(),
                is_active: false,
                variables: vec![EnvironmentVariable {
                    id: None,
                    key: "base".into(),
                    value: "https://dev.example.com".into(),
                    is_secret: false,
                    enabled: true,
                }],
            },
        )
        .await
        .unwrap();
        let id = saved.id.unwrap();

        let plain = export_curl(&pool, &request(), Some(&id), false)
            .await
            .unwrap();
        assert_eq!(plain, "curl '{{base}}/x'");
        let resolved = export_curl(&pool, &request(), Some(&id), true)
            .await
            .unwrap();
        assert_eq!(resolved, "curl 'https://dev.example.com/x'");
        let none = export_curl(&pool, &request(), None, true).await.unwrap();
        assert_eq!(none, "curl '{{base}}/x'");

        let Err(error) = export_curl(&pool, &request(), Some("missing"), true).await else {
            panic!("expected not_found");
        };
        assert_eq!(error.code, ErrorCode::NotFound);
    }

    fn folder_of(path: &Path) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(path.parent().unwrap())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    async fn collection_with_request(pool: &SqlitePool) -> String {
        let collection = db::collections::create_collection(pool, "API", None)
            .await
            .unwrap();
        db::collections::save_request(
            pool,
            &crate::models::collection::SaveRequestInput {
                id: None,
                collection_id: collection.id.clone(),
                folder_id: None,
                name: "Health".into(),
                draft: request(),
            },
        )
        .await
        .unwrap();
        collection.id
    }

    #[tokio::test]
    async fn relative_paths_are_rejected() {
        let pool = test_pool().await;
        for result in [
            export_collection_file(&pool, "c", PathBuf::from("api.json")).await,
            export_collection_file(&pool, "c", PathBuf::from("/")).await,
        ] {
            let error = result.unwrap_err();
            assert_eq!(error.code, ErrorCode::Validation);
            assert_eq!(error.details.as_ref().unwrap()["field"], "filePath");
        }
        let error = import_collection_file(&pool, PathBuf::from("api.json"))
            .await
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::Validation);
    }

    #[tokio::test]
    async fn export_writes_the_file_and_import_reads_it_back() {
        let pool = test_pool().await;
        let id = collection_with_request(&pool).await;
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("api.banqeer.json");
        std::fs::write(&target, b"old content").unwrap();

        export_collection_file(&pool, &id, target.clone())
            .await
            .unwrap();
        assert_eq!(folder_of(&target), ["api.banqeer.json"]);
        let written = std::fs::read(&target).unwrap();
        assert!(written.starts_with(b"{\n  \"format\": \"banqeer.collection\""));

        let tree = import_collection_file(&pool, target).await.unwrap();
        assert_ne!(tree.id, id);
        assert_eq!(tree.name, "API");
        assert_eq!(tree.requests[0].name, "Health");
    }

    #[tokio::test]
    async fn export_failures() {
        let pool = test_pool().await;
        let dir = tempfile::tempdir().unwrap();
        let error = export_collection_file(&pool, "missing", dir.path().join("x.json"))
            .await
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::NotFound);

        let id = collection_with_request(&pool).await;
        let target = dir.path().join("no-such-folder").join("x.json");
        let error = export_collection_file(&pool, &id, target)
            .await
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::Io);
        assert!(!error.message.contains("no-such-folder"));
        assert!(std::fs::read_dir(dir.path()).unwrap().next().is_none());
    }

    #[tokio::test]
    async fn postman_export_and_import_round_trip() {
        let pool = test_pool().await;
        let id = collection_with_request(&pool).await;
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("api.postman_collection.json");

        export_postman_file(&pool, &id, target.clone())
            .await
            .unwrap();
        assert_eq!(folder_of(&target), ["api.postman_collection.json"]);
        let written: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&target).unwrap()).unwrap();
        assert_eq!(written["info"]["schema"], postman::SCHEMA_V2_1);

        let imported = import_postman_file(&pool, target).await.unwrap();
        assert_ne!(imported.collection.id, id);
        assert_eq!(imported.collection.name, "API");
        assert_eq!(imported.collection.requests[0].name, "Health");
        assert!(imported.warnings.is_empty());
    }

    #[tokio::test]
    async fn postman_failures() {
        let pool = test_pool().await;
        let dir = tempfile::tempdir().unwrap();
        let error = export_postman_file(&pool, "c", PathBuf::from("x.json"))
            .await
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::Validation);
        let error = export_postman_file(&pool, "missing", dir.path().join("x.json"))
            .await
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::NotFound);

        let error = import_postman_file(&pool, PathBuf::from("x.json"))
            .await
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::Validation);
        let native = dir.path().join("native.json");
        std::fs::write(
            &native,
            b"{\"format\":\"banqeer.collection\",\"version\":1}",
        )
        .unwrap();
        let error = import_postman_file(&pool, native).await.unwrap_err();
        assert_eq!(error.code, ErrorCode::Parse);
        assert!(db::collections::list(&pool).await.unwrap().is_empty());
    }

    #[test]
    fn free_environment_names() {
        let taken = vec!["API".to_owned(), "API 2".to_owned()];
        assert_eq!(free_environment_name("Shop", &taken), "Shop");
        assert_eq!(free_environment_name("API", &taken), "API 3");
    }

    #[tokio::test]
    async fn openapi_import_creates_a_collection_and_an_environment() {
        let pool = test_pool().await;
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("api.yaml");
        std::fs::write(
            &source,
            "openapi: 3.0.0\ninfo: { title: API }\nservers: [{ url: 'https://api.example.com' }]\npaths:\n  /health:\n    get: { summary: Health }\n",
        )
        .unwrap();

        let first = import_openapi_file(&pool, source.clone()).await.unwrap();
        assert_eq!(first.collection.name, "API");
        assert_eq!(first.collection.requests[0].name, "Health");
        let environment = first.environment.unwrap();
        assert_eq!(environment.name, "API");
        assert_eq!(environment.variables[0].key, "baseUrl");
        assert_eq!(environment.variables[0].value, "https://api.example.com");
        assert!(first.warnings.is_empty());

        let second = import_openapi_file(&pool, source).await.unwrap();
        assert_eq!(second.environment.unwrap().name, "API 2");
    }

    #[tokio::test]
    async fn openapi_export_uses_the_active_environment_for_servers() {
        let pool = test_pool().await;
        let collection = db::collections::create_collection(&pool, "Shop", None)
            .await
            .unwrap();
        db::collections::save_request(
            &pool,
            &crate::models::collection::SaveRequestInput {
                id: None,
                collection_id: collection.id.clone(),
                folder_id: None,
                name: "Items".into(),
                draft: RequestDraft {
                    url: "{{base}}/items".into(),
                    ..RequestDraft::default()
                },
            },
        )
        .await
        .unwrap();
        let saved = db::environments::save(
            &pool,
            &Environment {
                id: None,
                group_id: None,
                name: "Dev".into(),
                is_active: false,
                variables: vec![
                    EnvironmentVariable {
                        id: None,
                        key: "base".into(),
                        value: "https://dev.shop.com".into(),
                        is_secret: false,
                        enabled: true,
                    },
                    EnvironmentVariable {
                        id: None,
                        key: "token".into(),
                        value: "never-written".into(),
                        is_secret: true,
                        enabled: true,
                    },
                ],
            },
        )
        .await
        .unwrap();
        db::environments::set_active(&pool, saved.id.as_deref())
            .await
            .unwrap();

        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("shop.json");
        let result = export_openapi_file(&pool, &collection.id, target.clone())
            .await
            .unwrap();
        assert!(result.warnings.is_empty());
        let text = std::fs::read_to_string(&target).unwrap();
        assert!(!text.contains("never-written"));
        let document: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(
            document["servers"][0]["variables"]["base"]["default"],
            "https://dev.shop.com"
        );
        assert!(document["paths"]["/items"]["get"].is_object());

        let yaml = dir.path().join("shop.yaml");
        export_openapi_file(&pool, &collection.id, yaml.clone())
            .await
            .unwrap();
        assert!(
            std::fs::read_to_string(yaml)
                .unwrap()
                .starts_with("openapi: 3.0.3")
        );
    }

    #[tokio::test]
    async fn openapi_failures() {
        let pool = test_pool().await;
        let dir = tempfile::tempdir().unwrap();
        let error = import_openapi_file(&pool, PathBuf::from("a.yaml"))
            .await
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::Validation);
        let swagger = dir.path().join("old.yaml");
        std::fs::write(&swagger, "swagger: '2.0'\n").unwrap();
        let error = import_openapi_file(&pool, swagger).await.unwrap_err();
        assert_eq!(error.code, ErrorCode::Parse);
        assert!(db::collections::list(&pool).await.unwrap().is_empty());
        let error = export_openapi_file(&pool, "missing", dir.path().join("x.yaml"))
            .await
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::NotFound);
    }

    #[tokio::test]
    async fn import_failures() {
        let pool = test_pool().await;
        let dir = tempfile::tempdir().unwrap();

        let missing = import_collection_file(&pool, dir.path().join("missing.json"))
            .await
            .unwrap_err();
        assert_eq!(missing.code, ErrorCode::Io);
        let folder = import_collection_file(&pool, dir.path().to_path_buf())
            .await
            .unwrap_err();
        assert_eq!(folder.code, ErrorCode::Io);

        let bad = dir.path().join("bad.json");
        std::fs::write(&bad, b"{\"format\":\"other\"}").unwrap();
        let error = import_collection_file(&pool, bad).await.unwrap_err();
        assert_eq!(error.code, ErrorCode::Parse);

        let large = dir.path().join("large.json");
        let file = std::fs::File::create(&large).unwrap();
        file.set_len(MAX_COLLECTION_FILE_BYTES + 1).unwrap();
        let error = import_collection_file(&pool, large).await.unwrap_err();
        assert_eq!(error.code, ErrorCode::Validation);
        assert_eq!(error.details.as_ref().unwrap()["field"], "filePath");

        assert!(db::collections::list(&pool).await.unwrap().is_empty());
    }
}
