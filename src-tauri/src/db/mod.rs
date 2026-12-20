//! SQLite access: open the database with the agreed pragmas and run the
//! embedded migrations (ADR-0009).

use std::path::Path;
use std::time::Duration;

use sqlx::SqlitePool;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};

use crate::error::AppError;

pub mod collection_files;
pub mod collections;
pub mod data;
pub mod environments;
pub mod examples;
pub mod history;
pub mod settings;
pub mod tabs;

/// SQL expression for the current UTC time as ISO-8601 text with
/// milliseconds (`2026-11-27T16:38:21.123Z`, `database-schema.md`).
/// A macro so it can be joined into static query strings with `concat!`
/// (SQLx only takes `&'static str` queries without an audit wrapper).
macro_rules! now_sql {
    () => {
        "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
    };
}
pub(crate) use now_sql;

/// [`now_sql!`] as a constant.
pub const NOW_SQL: &str = now_sql!();

/// Database file name inside the app data directory.
pub const DB_FILE_NAME: &str = "banqeer.db";

fn connect_options(path: &Path) -> SqliteConnectOptions {
    SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(5))
}

/// Opens (or creates) the database file and runs pending migrations.
pub async fn open(path: &Path) -> Result<SqlitePool, AppError> {
    let pool = SqlitePoolOptions::new()
        .connect_with(connect_options(path))
        .await?;
    migrate(&pool).await?;
    Ok(pool)
}

/// Runs the migrations embedded from `src-tauri/migrations/`. Migrations
/// applied by a newer banqeer are tolerated, so going back to an older
/// version still starts (migrations are additive, ADR-0009, ADR-0020).
pub async fn migrate(pool: &SqlitePool) -> Result<(), AppError> {
    let mut migrator = sqlx::migrate!();
    migrator.set_ignore_missing(true);
    migrator.run(pool).await?;
    Ok(())
}

/// Opens a fresh in-memory database with the production pragmas that matter
/// for behavior (foreign keys) and runs the real migrations. Shared by every
/// DB test module.
#[cfg(test)]
pub(crate) async fn test_pool() -> SqlitePool {
    let options = SqliteConnectOptions::new()
        .in_memory(true)
        .foreign_keys(true);
    // Each in-memory connection is a separate database, so keep exactly one.
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .min_connections(1)
        .idle_timeout(None)
        .max_lifetime(None)
        .connect_with(options)
        .await
        .expect("open in-memory database");
    migrate(&pool).await.expect("run migrations");
    pool
}

#[cfg(test)]
mod schema_tests;

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn open_creates_file_with_wal_and_foreign_keys() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(DB_FILE_NAME);

        let pool = open(&path).await.unwrap();
        assert!(path.is_file());

        let journal_mode: String = sqlx::query_scalar("PRAGMA journal_mode")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(journal_mode, "wal");

        let foreign_keys: i64 = sqlx::query_scalar("PRAGMA foreign_keys")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(foreign_keys, 1);

        let busy_timeout: i64 = sqlx::query_scalar("PRAGMA busy_timeout")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(busy_timeout, 5000);

        pool.close().await;
    }

    #[tokio::test]
    async fn open_is_idempotent() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(DB_FILE_NAME);

        open(&path).await.unwrap().close().await;
        open(&path).await.unwrap().close().await;
    }
}
