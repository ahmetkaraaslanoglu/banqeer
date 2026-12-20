//! `app_settings` queries. Missing or unreadable keys fall back to the
//! defaults in Rust; defaults are never seeded (`database-schema.md`).

use serde::de::DeserializeOwned;
use sqlx::SqlitePool;

use crate::error::AppError;
use crate::models::settings::{
    DataSettings, EditorSettings, FONT_SIZES, HttpSettings, KEY_EDITOR_AUTO_CLOSE_BRACKETS,
    KEY_EDITOR_AUTO_PRETTY, KEY_EDITOR_FONT_SIZE, KEY_EDITOR_TAB_SIZE, KEY_EDITOR_WORD_WRAP,
    KEY_FOLLOW_REDIRECTS, KEY_HISTORY_LIMIT, KEY_THEME, KEY_TIMEOUT_MS, KEY_UPDATE_AUTO_CHECK,
    KEY_UPDATE_LAST_CHECKED_AT, KEY_UPDATE_LAST_NOTIFIED_VERSION, KEY_VERIFY_TLS, TAB_SIZES,
    UiSettings, UpdateSettings,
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

/// Reads the interface settings; each missing or unreadable key (or an
/// unsupported editor value) uses its default.
pub async fn get_ui(pool: &SqlitePool) -> Result<UiSettings, AppError> {
    let rows: Vec<(String, String)> =
        sqlx::query_as("SELECT key, value_json FROM app_settings WHERE key IN (?, ?, ?, ?, ?, ?)")
            .bind(KEY_THEME)
            .bind(KEY_EDITOR_FONT_SIZE)
            .bind(KEY_EDITOR_TAB_SIZE)
            .bind(KEY_EDITOR_WORD_WRAP)
            .bind(KEY_EDITOR_AUTO_PRETTY)
            .bind(KEY_EDITOR_AUTO_CLOSE_BRACKETS)
            .fetch_all(pool)
            .await?;

    let mut settings = UiSettings::default();
    let editor = &mut settings.editor;
    for (key, value_json) in &rows {
        match key.as_str() {
            KEY_THEME => read_value(key, value_json, &mut settings.theme),
            KEY_EDITOR_FONT_SIZE => read_value(key, value_json, &mut editor.font_size),
            KEY_EDITOR_TAB_SIZE => read_value(key, value_json, &mut editor.tab_size),
            KEY_EDITOR_WORD_WRAP => read_value(key, value_json, &mut editor.word_wrap),
            KEY_EDITOR_AUTO_PRETTY => read_value(key, value_json, &mut editor.auto_pretty),
            KEY_EDITOR_AUTO_CLOSE_BRACKETS => {
                read_value(key, value_json, &mut editor.auto_close_brackets);
            }
            _ => {}
        }
    }
    // Values from an older or edited database that the UI does not offer.
    let defaults = EditorSettings::default();
    if !FONT_SIZES.contains(&settings.editor.font_size) {
        settings.editor.font_size = defaults.font_size;
    }
    if !TAB_SIZES.contains(&settings.editor.tab_size) {
        settings.editor.tab_size = defaults.tab_size;
    }
    Ok(settings)
}

/// Writes the interface settings, in one transaction.
pub async fn update_ui(pool: &SqlitePool, settings: &UiSettings) -> Result<(), AppError> {
    settings.validate()?;
    let editor = &settings.editor;
    let values = [
        (KEY_THEME, to_json(&settings.theme)?),
        (KEY_EDITOR_FONT_SIZE, to_json(&editor.font_size)?),
        (KEY_EDITOR_TAB_SIZE, to_json(&editor.tab_size)?),
        (KEY_EDITOR_WORD_WRAP, to_json(&editor.word_wrap)?),
        (KEY_EDITOR_AUTO_PRETTY, to_json(&editor.auto_pretty)?),
        (
            KEY_EDITOR_AUTO_CLOSE_BRACKETS,
            to_json(&editor.auto_close_brackets)?,
        ),
    ];
    let mut tx = pool.begin().await?;
    for (key, value_json) in values {
        upsert(&mut tx, key, &value_json).await?;
    }
    tx.commit().await?;
    Ok(())
}

/// Reads the data settings; a missing, unreadable, or unsupported limit
/// uses the default.
pub async fn get_data(pool: &SqlitePool) -> Result<DataSettings, AppError> {
    let value_json: Option<String> =
        sqlx::query_scalar("SELECT value_json FROM app_settings WHERE key = ?")
            .bind(KEY_HISTORY_LIMIT)
            .fetch_optional(pool)
            .await?;
    let mut settings = DataSettings::default();
    if let Some(value_json) = value_json {
        read_value(KEY_HISTORY_LIMIT, &value_json, &mut settings.history_limit);
    }
    if settings.validate().is_err() {
        settings = DataSettings::default();
    }
    Ok(settings)
}

/// Writes the data settings.
pub async fn update_data(pool: &SqlitePool, settings: &DataSettings) -> Result<(), AppError> {
    settings.validate()?;
    let mut tx = pool.begin().await?;
    upsert(
        &mut tx,
        KEY_HISTORY_LIMIT,
        &to_json(&settings.history_limit)?,
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

/// The update check settings; missing keys are `None` (ADR-0022).
pub async fn get_update(pool: &SqlitePool) -> Result<UpdateSettings, AppError> {
    let rows: Vec<(String, String)> =
        sqlx::query_as("SELECT key, value_json FROM app_settings WHERE key IN (?, ?, ?)")
            .bind(KEY_UPDATE_AUTO_CHECK)
            .bind(KEY_UPDATE_LAST_CHECKED_AT)
            .bind(KEY_UPDATE_LAST_NOTIFIED_VERSION)
            .fetch_all(pool)
            .await?;
    let mut settings = UpdateSettings::default();
    for (key, value_json) in rows {
        match key.as_str() {
            KEY_UPDATE_AUTO_CHECK => read_value(&key, &value_json, &mut settings.auto_check),
            KEY_UPDATE_LAST_CHECKED_AT => {
                read_value(&key, &value_json, &mut settings.last_checked_at);
            }
            KEY_UPDATE_LAST_NOTIFIED_VERSION => {
                read_value(&key, &value_json, &mut settings.last_notified_version);
            }
            _ => {}
        }
    }
    Ok(settings)
}

/// Replaces the update check settings.
pub async fn update_update(pool: &SqlitePool, settings: &UpdateSettings) -> Result<(), AppError> {
    let mut tx = pool.begin().await?;
    upsert(
        &mut tx,
        KEY_UPDATE_AUTO_CHECK,
        &to_json(&settings.auto_check)?,
    )
    .await?;
    upsert(
        &mut tx,
        KEY_UPDATE_LAST_CHECKED_AT,
        &to_json(&settings.last_checked_at)?,
    )
    .await?;
    upsert(
        &mut tx,
        KEY_UPDATE_LAST_NOTIFIED_VERSION,
        &to_json(&settings.last_notified_version)?,
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

async fn upsert(
    conn: &mut sqlx::SqliteConnection,
    key: &str,
    value_json: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO app_settings (key, value_json) VALUES (?, ?) \
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
    )
    .bind(key)
    .bind(value_json)
    .execute(conn)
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
            update_ui(
                &pool,
                &UiSettings {
                    theme,
                    ..UiSettings::default()
                },
            )
            .await
            .unwrap();
            assert_eq!(get_ui(&pool).await.unwrap().theme, theme);
        }
        // The theme and the five editor keys.
        assert_eq!(row_count(&pool).await, 6);

        sqlx::query("UPDATE app_settings SET value_json = '\"purple\"' WHERE key = ?")
            .bind(KEY_THEME)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(get_ui(&pool).await.unwrap().theme, Theme::System);
        // HTTP settings are not affected by the theme row.
        assert_eq!(get_http(&pool).await.unwrap(), HttpSettings::default());
    }

    #[tokio::test]
    async fn editor_settings_round_trip_and_fall_back_per_key() {
        let pool = test_pool().await;
        let settings = UiSettings {
            editor: EditorSettings {
                font_size: 14,
                tab_size: 4,
                word_wrap: true,
                auto_pretty: false,
                auto_close_brackets: false,
            },
            ..UiSettings::default()
        };
        update_ui(&pool, &settings).await.unwrap();
        assert_eq!(get_ui(&pool).await.unwrap(), settings);

        // Unsupported or unreadable stored values fall back one by one.
        sqlx::query("UPDATE app_settings SET value_json = '15' WHERE key = ?")
            .bind(KEY_EDITOR_FONT_SIZE)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("UPDATE app_settings SET value_json = '\"x\"' WHERE key = ?")
            .bind(KEY_EDITOR_WORD_WRAP)
            .execute(&pool)
            .await
            .unwrap();
        let read = get_ui(&pool).await.unwrap();
        assert_eq!(read.editor.font_size, 12);
        assert!(!read.editor.word_wrap);
        assert_eq!(read.editor.tab_size, 4);

        let mut bad = settings;
        bad.editor.tab_size = 3;
        assert!(update_ui(&pool, &bad).await.is_err());
    }

    #[tokio::test]
    async fn data_settings_default_round_trip_and_fallback() {
        let pool = test_pool().await;
        assert_eq!(get_data(&pool).await.unwrap(), DataSettings::default());
        update_data(&pool, &DataSettings { history_limit: 100 })
            .await
            .unwrap();
        assert_eq!(get_data(&pool).await.unwrap().history_limit, 100);
        assert!(
            update_data(&pool, &DataSettings { history_limit: 7 })
                .await
                .is_err()
        );
        sqlx::query("UPDATE app_settings SET value_json = '42' WHERE key = ?")
            .bind(KEY_HISTORY_LIMIT)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(get_data(&pool).await.unwrap(), DataSettings::default());
    }
}

#[cfg(test)]
mod update_tests {
    use super::*;
    use crate::db::test_pool;

    #[tokio::test]
    async fn update_settings_default_to_not_asked_and_round_trip() {
        let pool = test_pool().await;
        assert_eq!(get_update(&pool).await.unwrap(), UpdateSettings::default());
        let settings = UpdateSettings {
            auto_check: Some(true),
            last_checked_at: Some("2026-12-20T10:00:00.000Z".into()),
            last_notified_version: Some("1.4.0".into()),
        };
        update_update(&pool, &settings).await.unwrap();
        assert_eq!(get_update(&pool).await.unwrap(), settings);
        let cleared = UpdateSettings {
            auto_check: Some(false),
            ..UpdateSettings::default()
        };
        update_update(&pool, &cleared).await.unwrap();
        assert_eq!(get_update(&pool).await.unwrap(), cleared);
    }
}
