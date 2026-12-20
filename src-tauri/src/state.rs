//! Shared application state managed by Tauri.

use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};

use sqlx::SqlitePool;

use crate::db;
use crate::error::AppError;
use crate::http::body_store::{self, BodyStore};
use crate::http::client::{build_client, needs_rebuild};
use crate::http::executions::Executions;
use crate::models::settings::HttpSettings;
use crate::models::workspace::{Workspace, WorkspaceList};
use crate::workspaces::{self, Registry, WorkspaceEntry};

pub struct AppState {
    /// `banqeer.db`: the shared settings (and the Default workspace's data).
    pub settings_db: SqlitePool,
    /// The active workspace's database; swapped by `switch_workspace`.
    workspace_db: RwLock<SqlitePool>,
    /// The data folder (registry and workspace files); empty in tests that
    /// build the state from a pool.
    data_dir: PathBuf,
    /// The workspace registry; also serializes workspace operations.
    registry: tokio::sync::Mutex<Registry>,
    pub http: HttpState,
    /// In-flight `http_execute` tasks by execution id.
    pub executions: Executions,
    /// Temporary response body files of this session.
    pub body_store: Arc<BodyStore>,
    /// Serializes `update_http_settings` so concurrent updates cannot
    /// interleave between persisting and swapping.
    settings_update: tokio::sync::Mutex<()>,
}

/// Current HTTP settings and the shared client built from them. Both live
/// behind one lock so readers always see a matching pair. Readers clone what
/// they need (`reqwest::Client` is cheap to clone) and never hold the guard
/// across an `.await`.
pub struct HttpState {
    inner: RwLock<HttpInner>,
}

struct HttpInner {
    settings: HttpSettings,
    client: reqwest::Client,
}

fn poisoned() -> AppError {
    AppError::internal("An internal error occurred.")
}

impl HttpState {
    pub fn new(settings: HttpSettings) -> Result<Self, AppError> {
        let client = build_client(&settings)?;
        Ok(Self {
            inner: RwLock::new(HttpInner { settings, client }),
        })
    }

    /// Settings and client from one lock read, so an execution uses a
    /// matching pair (e.g. for `tlsVerificationDisabled`).
    pub fn snapshot(&self) -> Result<(HttpSettings, reqwest::Client), AppError> {
        let inner = self.inner.read().map_err(|_| poisoned())?;
        Ok((inner.settings, inner.client.clone()))
    }

    pub fn settings(&self) -> Result<HttpSettings, AppError> {
        Ok(self.inner.read().map_err(|_| poisoned())?.settings)
    }

    /// The current shared client. Executions keep the clone they took, so a
    /// later rebuild does not affect requests already in flight.
    pub fn client(&self) -> Result<reqwest::Client, AppError> {
        Ok(self.inner.read().map_err(|_| poisoned())?.client.clone())
    }

    /// Builds the client `new` needs, or `None` when the current one can be
    /// kept (only the timeout changed). Changes nothing.
    pub fn prepare(&self, new: &HttpSettings) -> Result<Option<reqwest::Client>, AppError> {
        let current = self.settings()?;
        if needs_rebuild(&current, new) {
            build_client(new).map(Some)
        } else {
            Ok(None)
        }
    }

    /// Replaces the settings and, when given, the client.
    pub fn commit(
        &self,
        new: HttpSettings,
        client: Option<reqwest::Client>,
    ) -> Result<(), AppError> {
        let mut inner = self.inner.write().map_err(|_| poisoned())?;
        inner.settings = new;
        if let Some(client) = client {
            inner.client = client;
        }
        Ok(())
    }
}

impl AppState {
    /// Startup sequence: create the data directory, open and migrate the
    /// database, load the settings and build the HTTP client, and reset the
    /// temporary response body directory.
    pub async fn initialize(data_dir: &Path, cache_dir: &Path) -> Result<Self, AppError> {
        std::fs::create_dir_all(data_dir)?;
        let db_path = data_dir.join(db::DB_FILE_NAME);
        let settings_db = db::open(&db_path).await?;
        log::info!("startup: database opened and migrations applied");

        // The registry; created with the Default workspace on first start.
        let mut registry = match workspaces::load(data_dir)? {
            Some(registry) => registry,
            None => {
                let registry = Registry::new_default(&now(&settings_db).await?);
                workspaces::save(data_dir, &registry)?;
                registry
            }
        };
        // A workspace whose file went missing falls back to Default.
        let active = registry.active().clone();
        if !active.is_default() && !workspaces::database_path(data_dir, &active).is_file() {
            registry.active_id = registry.default_entry().id.clone();
            workspaces::save(data_dir, &registry)?;
        }
        let active = registry.active().clone();
        let workspace_db = if active.is_default() {
            settings_db.clone()
        } else {
            db::open(&workspaces::database_path(data_dir, &active)).await?
        };
        log::info!("startup: workspace opened");

        let responses_dir = body_store::reset_responses_dir(cache_dir)?;
        log::info!("startup: temporary response directory reset");

        let mut state = Self::from_pool(settings_db, responses_dir).await?;
        state.workspace_db = RwLock::new(workspace_db);
        state.data_dir = data_dir.to_path_buf();
        state.registry = tokio::sync::Mutex::new(registry);
        log::info!("startup: settings loaded and HTTP client built");

        Ok(state)
    }

    /// The active workspace's database (a cheap clone of the pool). Callers
    /// take it once per command, so a switch never splits one command
    /// across two workspaces.
    pub fn db(&self) -> SqlitePool {
        self.workspace_db
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()
    }

    fn list_of(registry: &Registry) -> WorkspaceList {
        WorkspaceList {
            active_id: registry.active().id.clone(),
            workspaces: registry
                .workspaces
                .iter()
                .map(|entry| Workspace {
                    id: entry.id.clone(),
                    name: entry.name.clone(),
                    is_default: entry.is_default(),
                    created_at: entry.created_at.clone(),
                })
                .collect(),
        }
    }

    /// The active workspace's database file.
    pub async fn active_database_path(&self) -> PathBuf {
        let registry = self.registry.lock().await;
        workspaces::database_path(&self.data_dir, registry.active())
    }

    /// `workspace_list`.
    pub async fn list_workspaces(&self) -> WorkspaceList {
        Self::list_of(&*self.registry.lock().await)
    }

    /// Opens `entry`'s database and makes it active (requests in flight are
    /// cancelled). The old pool is closed unless it is the settings pool.
    async fn activate(
        &self,
        registry: &mut Registry,
        entry: &WorkspaceEntry,
    ) -> Result<(), AppError> {
        let pool = if entry.is_default() {
            self.settings_db.clone()
        } else {
            db::open(&workspaces::database_path(&self.data_dir, entry)).await?
        };
        self.executions.cancel_all();
        let previous_active = registry.active().clone();
        let mut next = registry.clone();
        next.active_id = entry.id.clone();
        workspaces::save(&self.data_dir, &next)?;
        *registry = next;
        let old = {
            let mut slot = self
                .workspace_db
                .write()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            std::mem::replace(&mut *slot, pool)
        };
        if !previous_active.is_default() {
            old.close().await;
        }
        Ok(())
    }

    /// `workspace_switch`.
    pub async fn switch_workspace(&self, id: &str) -> Result<WorkspaceList, AppError> {
        let mut registry = self.registry.lock().await;
        let entry = registry.find(id)?.clone();
        if registry.active_id != entry.id {
            self.activate(&mut registry, &entry).await?;
        }
        Ok(Self::list_of(&registry))
    }

    /// `workspace_create`: a new, empty workspace, made active.
    pub async fn create_workspace(&self, name: &str) -> Result<WorkspaceList, AppError> {
        let mut registry = self.registry.lock().await;
        let mut next = registry.clone();
        let entry = next.add(name, &now(&self.settings_db).await?)?;
        let path = workspaces::database_path(&self.data_dir, &entry);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        // Create and migrate the file, then list it and switch to it.
        db::open(&path).await?.close().await;
        workspaces::save(&self.data_dir, &next)?;
        *registry = next;
        self.activate(&mut registry, &entry).await?;
        Ok(Self::list_of(&registry))
    }

    /// `workspace_rename`.
    pub async fn rename_workspace(&self, id: &str, name: &str) -> Result<WorkspaceList, AppError> {
        let mut registry = self.registry.lock().await;
        let mut next = registry.clone();
        next.rename(id, name)?;
        workspaces::save(&self.data_dir, &next)?;
        *registry = next;
        Ok(Self::list_of(&registry))
    }

    /// `workspace_delete`: removes a workspace and its file; the active one
    /// first switches to Default.
    pub async fn delete_workspace(&self, id: &str) -> Result<WorkspaceList, AppError> {
        let mut registry = self.registry.lock().await;
        let entry = registry.find(id)?.clone();
        if !entry.is_default() && registry.active_id == entry.id {
            let fallback = registry.default_entry().clone();
            self.activate(&mut registry, &fallback).await?;
        }
        let mut next = registry.clone();
        let removed = next.remove(id)?;
        workspaces::save(&self.data_dir, &next)?;
        *registry = next;
        workspaces::delete_files(&workspaces::database_path(&self.data_dir, &removed))?;
        Ok(Self::list_of(&registry))
    }

    /// Loads the HTTP settings from `db` and builds the shared client; body
    /// files go to `responses_dir` (created by `reset_responses_dir`).
    pub async fn from_pool(db: SqlitePool, responses_dir: PathBuf) -> Result<Self, AppError> {
        let settings = db::settings::get_http(&db).await?;
        warn_if_tls_disabled(&settings);
        let http = HttpState::new(settings)?;
        Ok(Self {
            settings_db: db.clone(),
            workspace_db: RwLock::new(db),
            data_dir: PathBuf::new(),
            registry: tokio::sync::Mutex::new(Registry::new_default("")),
            http,
            executions: Executions::new(),
            body_store: Arc::new(BodyStore::new(responses_dir)),
            settings_update: tokio::sync::Mutex::new(()),
        })
    }

    /// `settings_update`: validate, build the new client if needed (fails
    /// before anything is written), persist, then swap. If persisting fails,
    /// the in-memory settings and client are unchanged.
    pub async fn update_http_settings(&self, new: HttpSettings) -> Result<HttpSettings, AppError> {
        new.validate()?;
        let _guard = self.settings_update.lock().await;
        let old = self.http.settings()?;
        let client = self.http.prepare(&new)?;
        db::settings::update_http(&self.settings_db, &new).await?;
        self.http.commit(new, client)?;
        if old.verify_tls {
            warn_if_tls_disabled(&new);
        }
        Ok(new)
    }
}

/// The current time in the database's ISO format (UTC, milliseconds).
async fn now(pool: &SqlitePool) -> Result<String, AppError> {
    Ok(sqlx::query_scalar(concat!("SELECT ", db::now_sql!()))
        .fetch_one(pool)
        .await?)
}

fn warn_if_tls_disabled(settings: &HttpSettings) {
    if !settings.verify_tls {
        log::warn!("TLS certificate verification is disabled");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use crate::models::settings::MAX_TIMEOUT_MS;
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    #[tokio::test]
    async fn initialize_creates_database_and_empty_responses_dir() {
        let root = tempfile::tempdir().unwrap();
        let data_dir = root.path().join("data");
        let cache_dir = root.path().join("cache");

        let state = AppState::initialize(&data_dir, &cache_dir).await.unwrap();

        assert!(data_dir.join(db::DB_FILE_NAME).is_file());
        let responses = cache_dir.join(body_store::RESPONSES_DIR_NAME);
        assert!(responses.is_dir());
        assert_eq!(std::fs::read_dir(responses).unwrap().count(), 0);
        assert_eq!(state.http.settings().unwrap(), HttpSettings::default());
        state.db().close().await;
    }

    #[tokio::test]
    async fn initialize_loads_saved_settings() {
        let root = tempfile::tempdir().unwrap();
        let data_dir = root.path().join("data");
        let cache_dir = root.path().join("cache");
        let saved = HttpSettings {
            timeout_ms: 12_000,
            follow_redirects: false,
            verify_tls: false,
        };

        let first = AppState::initialize(&data_dir, &cache_dir).await.unwrap();
        first.update_http_settings(saved).await.unwrap();
        first.db().close().await;

        let second = AppState::initialize(&data_dir, &cache_dir).await.unwrap();
        assert_eq!(second.http.settings().unwrap(), saved);
        second.db().close().await;
    }

    async fn redirect_status(state: &AppState, server: &MockServer) -> u16 {
        state
            .http
            .client()
            .unwrap()
            .get(format!("{}/start", server.uri()))
            .send()
            .await
            .unwrap()
            .status()
            .as_u16()
    }

    #[tokio::test]
    async fn update_persists_and_swaps_the_client() {
        let server = MockServer::start().await;
        Mock::given(path("/start"))
            .respond_with(ResponseTemplate::new(302).insert_header("Location", "/end"))
            .mount(&server)
            .await;
        Mock::given(path("/end"))
            .respond_with(ResponseTemplate::new(200))
            .mount(&server)
            .await;

        let state = AppState::from_pool(db::test_pool().await, PathBuf::from("unused-responses"))
            .await
            .unwrap();
        assert_eq!(redirect_status(&state, &server).await, 200);

        let new = HttpSettings {
            follow_redirects: false,
            ..HttpSettings::default()
        };
        assert_eq!(state.update_http_settings(new).await.unwrap(), new);
        assert_eq!(state.http.settings().unwrap(), new);
        assert_eq!(
            db::settings::get_http(&state.settings_db).await.unwrap(),
            new
        );
        assert_eq!(redirect_status(&state, &server).await, 302);
    }

    #[tokio::test]
    async fn timeout_only_change_keeps_the_client() {
        let state = AppState::from_pool(db::test_pool().await, PathBuf::from("unused-responses"))
            .await
            .unwrap();
        let new = HttpSettings {
            timeout_ms: 9_000,
            ..HttpSettings::default()
        };
        assert!(state.http.prepare(&new).unwrap().is_none());

        state.update_http_settings(new).await.unwrap();
        assert_eq!(state.http.settings().unwrap().timeout_ms, 9_000);

        let tls_off = HttpSettings {
            verify_tls: false,
            ..new
        };
        assert!(state.http.prepare(&tls_off).unwrap().is_some());
    }

    #[tokio::test]
    async fn invalid_update_changes_nothing() {
        let state = AppState::from_pool(db::test_pool().await, PathBuf::from("unused-responses"))
            .await
            .unwrap();
        let invalid = HttpSettings {
            timeout_ms: MAX_TIMEOUT_MS + 1,
            follow_redirects: false,
            verify_tls: false,
        };
        let error = state.update_http_settings(invalid).await.unwrap_err();
        assert_eq!(error.code, ErrorCode::Validation);
        assert_eq!(state.http.settings().unwrap(), HttpSettings::default());
        let rows: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM app_settings")
            .fetch_one(&state.db())
            .await
            .unwrap();
        assert_eq!(rows, 0);
    }

    #[tokio::test]
    async fn database_failure_leaves_memory_unchanged() {
        let state = AppState::from_pool(db::test_pool().await, PathBuf::from("unused-responses"))
            .await
            .unwrap();
        sqlx::query("DROP TABLE app_settings")
            .execute(&state.db())
            .await
            .unwrap();

        let new = HttpSettings {
            timeout_ms: 1_000,
            follow_redirects: false,
            verify_tls: false,
        };
        let error = state.update_http_settings(new).await.unwrap_err();
        assert_eq!(error.code, ErrorCode::Database);
        assert_eq!(state.http.settings().unwrap(), HttpSettings::default());
    }
}

#[cfg(test)]
mod workspace_tests {
    use super::*;
    use crate::error::ErrorCode;

    async fn collection_names(state: &AppState) -> Vec<String> {
        db::collections::list(&state.db())
            .await
            .unwrap()
            .into_iter()
            .map(|tree| tree.name)
            .collect()
    }

    #[tokio::test]
    async fn first_start_creates_default_over_existing_data() {
        let root = tempfile::tempdir().unwrap();
        let data_dir = root.path().join("data");
        let cache_dir = root.path().join("cache");
        // Data from before workspaces existed.
        std::fs::create_dir_all(&data_dir).unwrap();
        let old = db::open(&data_dir.join(db::DB_FILE_NAME)).await.unwrap();
        db::collections::create_collection(&old, "Kept", None)
            .await
            .unwrap();
        old.close().await;

        let state = AppState::initialize(&data_dir, &cache_dir).await.unwrap();
        let list = state.list_workspaces().await;
        assert_eq!(list.workspaces.len(), 1);
        assert!(list.workspaces[0].is_default);
        assert_eq!(list.workspaces[0].name, "Default");
        assert_eq!(list.active_id, list.workspaces[0].id);
        assert!(data_dir.join(workspaces::REGISTRY_FILE).is_file());
        assert_eq!(collection_names(&state).await, ["Kept"]);
    }

    #[tokio::test]
    async fn workspaces_keep_data_apart_and_share_settings() {
        let root = tempfile::tempdir().unwrap();
        let data_dir = root.path().join("data");
        let cache_dir = root.path().join("cache");
        let state = AppState::initialize(&data_dir, &cache_dir).await.unwrap();
        let default_id = state.list_workspaces().await.active_id;
        db::collections::create_collection(&state.db(), "Work API", None)
            .await
            .unwrap();

        let list = state.create_workspace("Personal").await.unwrap();
        let personal = list
            .workspaces
            .iter()
            .find(|workspace| workspace.name == "Personal")
            .unwrap()
            .clone();
        assert_eq!(list.active_id, personal.id);
        assert!(collection_names(&state).await.is_empty());
        db::collections::create_collection(&state.db(), "Side project", None)
            .await
            .unwrap();
        assert!(
            data_dir
                .join(format!("workspaces/{}.db", personal.id))
                .is_file()
        );

        // Settings are shared.
        let changed = HttpSettings {
            timeout_ms: 5_000,
            ..HttpSettings::default()
        };
        state.update_http_settings(changed).await.unwrap();
        assert_eq!(
            db::settings::get_http(&state.settings_db).await.unwrap(),
            changed
        );

        state.switch_workspace(&default_id).await.unwrap();
        assert_eq!(collection_names(&state).await, ["Work API"]);
        state.switch_workspace(&personal.id).await.unwrap();
        assert_eq!(collection_names(&state).await, ["Side project"]);

        // The active workspace is remembered across restarts.
        state.db().close().await;
        drop(state);
        let again = AppState::initialize(&data_dir, &cache_dir).await.unwrap();
        assert_eq!(again.list_workspaces().await.active_id, personal.id);
        assert_eq!(collection_names(&again).await, ["Side project"]);
        assert_eq!(again.http.settings().unwrap(), changed);
    }

    #[tokio::test]
    async fn rename_and_delete() {
        let root = tempfile::tempdir().unwrap();
        let data_dir = root.path().join("data");
        let state = AppState::initialize(&data_dir, &root.path().join("cache"))
            .await
            .unwrap();
        let default_id = state.list_workspaces().await.active_id;
        let list = state.rename_workspace(&default_id, "Work").await.unwrap();
        assert_eq!(list.workspaces[0].name, "Work");

        let list = state.create_workspace("Personal").await.unwrap();
        let personal_id = list.active_id.clone();
        let file = data_dir.join(format!("workspaces/{personal_id}.db"));
        assert!(file.is_file());

        assert_eq!(
            state.delete_workspace(&default_id).await.unwrap_err().code,
            ErrorCode::Validation
        );
        // Deleting the active workspace falls back to Default.
        let list = state.delete_workspace(&personal_id).await.unwrap();
        assert_eq!(list.active_id, default_id);
        assert_eq!(list.workspaces.len(), 1);
        assert!(!file.exists());

        assert_eq!(
            state.switch_workspace("missing").await.unwrap_err().code,
            ErrorCode::NotFound
        );
        assert_eq!(
            state.create_workspace(" work ").await.unwrap_err().code,
            ErrorCode::Validation
        );
    }

    #[tokio::test]
    async fn a_missing_workspace_file_falls_back_to_default() {
        let root = tempfile::tempdir().unwrap();
        let data_dir = root.path().join("data");
        let cache_dir = root.path().join("cache");
        let state = AppState::initialize(&data_dir, &cache_dir).await.unwrap();
        let default_id = state.list_workspaces().await.active_id;
        let personal_id = state.create_workspace("Personal").await.unwrap().active_id;
        state.db().close().await;
        drop(state);
        workspaces::delete_files(&data_dir.join(format!("workspaces/{personal_id}.db"))).unwrap();

        let again = AppState::initialize(&data_dir, &cache_dir).await.unwrap();
        assert_eq!(again.list_workspaces().await.active_id, default_id);
    }
}
