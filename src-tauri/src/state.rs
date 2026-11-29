//! Shared application state managed by Tauri.

use std::path::Path;

use sqlx::SqlitePool;

use crate::db;
use crate::error::AppError;
use crate::http::body_store;

pub struct AppState {
    pub db: SqlitePool,
}

impl AppState {
    /// Startup sequence: create the data directory, open and migrate the
    /// database, and reset the temporary response body directory.
    pub async fn initialize(data_dir: &Path, cache_dir: &Path) -> Result<Self, AppError> {
        std::fs::create_dir_all(data_dir)?;
        let db_path = data_dir.join(db::DB_FILE_NAME);
        let db = db::open(&db_path).await?;
        log::info!("startup: database opened and migrations applied");

        body_store::reset_responses_dir(cache_dir)?;
        log::info!("startup: temporary response directory reset");

        Ok(Self { db })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
        state.db.close().await;
    }
}
