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

pub struct AppState {
    pub db: SqlitePool,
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
        let db = db::open(&db_path).await?;
        log::info!("startup: database opened and migrations applied");

        let responses_dir = body_store::reset_responses_dir(cache_dir)?;
        log::info!("startup: temporary response directory reset");

        let state = Self::from_pool(db, responses_dir).await?;
        log::info!("startup: settings loaded and HTTP client built");

        Ok(state)
    }

    /// Loads the HTTP settings from `db` and builds the shared client; body
    /// files go to `responses_dir` (created by `reset_responses_dir`).
    pub async fn from_pool(db: SqlitePool, responses_dir: PathBuf) -> Result<Self, AppError> {
        let settings = db::settings::get_http(&db).await?;
        warn_if_tls_disabled(&settings);
        let http = HttpState::new(settings)?;
        Ok(Self {
            db,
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
        db::settings::update_http(&self.db, &new).await?;
        self.http.commit(new, client)?;
        if old.verify_tls {
            warn_if_tls_disabled(&new);
        }
        Ok(new)
    }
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
        state.db.close().await;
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
        first.db.close().await;

        let second = AppState::initialize(&data_dir, &cache_dir).await.unwrap();
        assert_eq!(second.http.settings().unwrap(), saved);
        second.db.close().await;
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
        assert_eq!(db::settings::get_http(&state.db).await.unwrap(), new);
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
            .fetch_one(&state.db)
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
            .execute(&state.db)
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
