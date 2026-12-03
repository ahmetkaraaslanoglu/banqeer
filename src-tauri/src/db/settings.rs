//! `app_settings` queries. Missing or unreadable keys fall back to the
//! defaults in Rust; defaults are never seeded (`database-schema.md`).

use serde::de::DeserializeOwned;
use sqlx::SqlitePool;

use crate::error::AppError;
use crate::models::settings::{
    HttpSettings, KEY_FOLLOW_REDIRECTS, KEY_THEME, KEY_TIMEOUT_MS, KEY_VERIFY_TLS, UiSettings,
};

/// Reads the HTTP settings. Each key that is missing, whose stored JSON does
/// not match its type, or whose value fails validation, uses its default.
pub async fn get_http(pool: &SqlitePool) -> Result<HttpSettings, AppError> {
    let rows: Vec<(String, String)> =
        sqlx::query_as("SELECT key, value_json FROM app_settings WHERE key IN (?, ?, ?)")
            .bind(KEY_TIMEOUT_MS)
            .bind(KEY_FOLLOW_REDIRECTS)
            .bind(KEY_VERIFY_TLS)
            .fetch_all(pool)
            .await?;

    let mut settings = HttpSettings::default();
    for (key, value_json) in &rows {
        match key.as_str() {
            KEY_TIMEOUT_MS => read_value(key, value_json, &mut settings.timeout_ms),
            KEY_FOLLOW_REDIRECTS => read_value(key, value_json, &mut settings.follow_redirects),
            KEY_VERIFY_TLS => read_value(key, value_json, &mut settings.verify_tls),
            _ => {}
        }
    }
    if settings.validate().is_err() {
        log::warn!("settings: out-of-range value for {KEY_TIMEOUT_MS}, using the default");
        settings.timeout_ms = HttpSettings::default().timeout_ms;
    }
    Ok(settings)
}

/// Writes all three HTTP settings in one transaction.
pub async fn update_http(pool: &SqlitePool, settings: &HttpSettings) -> Result<(), AppError> {
    let values = [
        (KEY_TIMEOUT_MS, to_json(&settings.timeout_ms)?),
        (KEY_FOLLOW_REDIRECTS, to_json(&settings.follow_redirects)?),
        (KEY_VERIFY_TLS, to_json(&settings.verify_tls)?),
    ];

    let mut tx = pool.begin().await?;
    for (key, value_json) in values {
        sqlx::query(
            "INSERT INTO app_settings (key, value_json) VALUES (?, ?) \
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        )
        .bind(key)
        .bind(value_json)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// Reads the interface settings; a missing or unreadable theme is `system`.
pub async fn get_ui(pool: &SqlitePool) -> Result<UiSettings, AppError> {
    let value_json: Option<String> =
        sqlx::query_scalar("SELECT value_json FROM app_settings WHERE key = ?")
            .bind(KEY_THEME)
            .fetch_optional(pool)
            .await?;
    let mut settings = UiSettings::default();
    if let Some(value_json) = value_json {
        read_value(KEY_THEME, &value_json, &mut settings.theme);
    }
    Ok(settings)
}

/// Writes the interface settings.
pub async fn update_ui(pool: &SqlitePool, settings: &UiSettings) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO app_settings (key, value_json) VALUES (?, ?) \
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
    )
    .bind(KEY_THEME)
    .bind(to_json(&settings.theme)?)
    .execute(pool)
    .await?;
    Ok(())
}

/// Replaces `target` with the parsed value; keeps the default and logs the
/// key name (never the value) when the stored JSON does not fit.
fn read_value<T: DeserializeOwned>(key: &str, value_json: &str, target: &mut T) {
    match serde_json::from_str(value_json) {
        Ok(value) => *target = value,
        Err(_) => log::warn!("settings: unreadable value for {key}, using the default"),
    }
}

fn to_json<T: serde::Serialize>(value: &T) -> Result<String, AppError> {
    serde_json::to_string(value).map_err(|_| AppError::internal("Could not encode a setting."))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_pool;

    async fn insert_raw(pool: &SqlitePool, key: &str, value_json: &str) {
        sqlx::query("INSERT INTO app_settings (key, value_json) VALUES (?, ?)")
            .bind(key)
            .bind(value_json)
            .execute(pool)
            .await
            .unwrap();
    }

    async fn row_count(pool: &SqlitePool) -> i64 {
        sqlx::query_scalar("SELECT COUNT(*) FROM app_settings")
            .fetch_one(pool)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn empty_table_returns_defaults_without_seeding() {
        let pool = test_pool().await;
        assert_eq!(get_http(&pool).await.unwrap(), HttpSettings::default());
        assert_eq!(row_count(&pool).await, 0);
    }

    #[tokio::test]
    async fn partial_keys_combine_saved_values_and_defaults() {
        let pool = test_pool().await;
        insert_raw(&pool, KEY_VERIFY_TLS, "false").await;

        let settings = get_http(&pool).await.unwrap();
        assert_eq!(
            settings,
            HttpSettings {
                verify_tls: false,
                ..HttpSettings::default()
            }
        );
    }

    #[tokio::test]
    async fn malformed_value_falls_back_to_the_default_for_that_key() {
        let pool = test_pool().await;
        insert_raw(&pool, KEY_FOLLOW_REDIRECTS, "\"abc\"").await;
        insert_raw(&pool, KEY_TIMEOUT_MS, "not json").await;
        insert_raw(&pool, KEY_VERIFY_TLS, "false").await;

        let settings = get_http(&pool).await.unwrap();
        assert_eq!(settings.timeout_ms, 0);
        assert!(settings.follow_redirects);
        assert!(!settings.verify_tls);
    }

    #[tokio::test]
    async fn out_of_range_timeout_falls_back_to_the_default() {
        let pool = test_pool().await;
        insert_raw(&pool, KEY_TIMEOUT_MS, "9007199254740992").await;
        insert_raw(&pool, KEY_FOLLOW_REDIRECTS, "false").await;

        let settings = get_http(&pool).await.unwrap();
        assert_eq!(settings.timeout_ms, 0);
        assert!(!settings.follow_redirects);
    }

    #[tokio::test]
    async fn unknown_keys_are_ignored() {
        let pool = test_pool().await;
        insert_raw(&pool, "ui.theme", "\"dark\"").await;
        assert_eq!(get_http(&pool).await.unwrap(), HttpSettings::default());
    }

    #[tokio::test]
    async fn update_then_get_round_trips() {
        let pool = test_pool().await;
        let saved = HttpSettings {
            timeout_ms: 45_000,
            follow_redirects: false,
            verify_tls: false,
        };
        update_http(&pool, &saved).await.unwrap();

        assert_eq!(get_http(&pool).await.unwrap(), saved);
        let stored: String =
            sqlx::query_scalar("SELECT value_json FROM app_settings WHERE key = ?")
                .bind(KEY_TIMEOUT_MS)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(stored, "45000");
    }

    #[tokio::test]
    async fn second_update_overwrites_and_keeps_three_rows() {
        let pool = test_pool().await;
        let first = HttpSettings {
            timeout_ms: 1_000,
            follow_redirects: false,
            verify_tls: false,
        };
        update_http(&pool, &first).await.unwrap();
        update_http(&pool, &HttpSettings::default()).await.unwrap();

        assert_eq!(get_http(&pool).await.unwrap(), HttpSettings::default());
        assert_eq!(row_count(&pool).await, 3);
    }

    #[tokio::test]
    async fn ui_settings_default_round_trip_and_fallback() {
        use crate::models::settings::Theme;
        let pool = test_pool().await;
        assert_eq!(get_ui(&pool).await.unwrap().theme, Theme::System);
        assert_eq!(row_count(&pool).await, 0);

        for theme in [Theme::Dark, Theme::Light, Theme::System] {
            update_ui(&pool, &UiSettings { theme }).await.unwrap();
            assert_eq!(get_ui(&pool).await.unwrap().theme, theme);
        }
        assert_eq!(row_count(&pool).await, 1);

        sqlx::query("UPDATE app_settings SET value_json = '\"purple\"' WHERE key = ?")
            .bind(KEY_THEME)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(get_ui(&pool).await.unwrap().theme, Theme::System);
        // HTTP settings are not affected by the theme row.
        assert_eq!(get_http(&pool).await.unwrap(), HttpSettings::default());
    }
}
