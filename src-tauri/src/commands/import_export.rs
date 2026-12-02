//! Import and export commands (`ipc-contracts.md#import-and-export`).
//! cURL in task 0012; collection files follow in their own task.

use sqlx::SqlitePool;
use tauri::State;

use crate::codecs::curl;
use crate::db;
use crate::error::AppError;
use crate::models::curl::CurlImport;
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
        &state.db,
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
}
