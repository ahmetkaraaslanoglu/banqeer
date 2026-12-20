//! Data commands (ADR-0016): `data_settings_get`, `data_settings_update`,
//! `data_location`, `data_reveal`, `data_reset`.

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::db;
use crate::error::{AppError, ErrorCode};
use crate::models::settings::DataSettings;
use crate::state::AppState;

/// Where the local database lives.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataLocation {
    /// The app data directory (holds `banqeer.db`).
    pub data_dir: String,
}

/// `data_settings_get`: the stored data settings, or the defaults.
#[tauri::command]
pub async fn data_settings_get(state: State<'_, AppState>) -> Result<DataSettings, AppError> {
    db::settings::get_data(&state.settings_db).await
}

/// `data_settings_update`: validate and persist; a lower history limit
/// deletes the oldest entries at once (0 keeps the existing ones).
#[tauri::command]
pub async fn data_settings_update(
    state: State<'_, AppState>,
    settings: DataSettings,
) -> Result<DataSettings, AppError> {
    db::settings::update_data(&state.settings_db, &settings).await?;
    if settings.history_limit > 0 {
        db::history::prune(&state.db(), i64::from(settings.history_limit)).await?;
    }
    Ok(settings)
}

fn data_dir(app: &AppHandle) -> Result<std::path::PathBuf, AppError> {
    crate::app_dirs::data_dir(app)
        .map_err(|_| AppError::new(ErrorCode::Io, "The data folder could not be found."))
}

/// `data_location`: the app data directory.
#[tauri::command]
pub fn data_location(app: AppHandle) -> Result<DataLocation, AppError> {
    let dir = data_dir(&app)?;
    Ok(DataLocation {
        data_dir: dir.to_string_lossy().into_owned(),
    })
}

/// `data_reveal`: shows the active workspace's database file in the file
/// manager, from Rust (the webview has no opener permission).
#[tauri::command]
pub async fn data_reveal(state: State<'_, AppState>) -> Result<(), AppError> {
    let path = state.active_database_path().await;
    tauri_plugin_opener::reveal_item_in_dir(path)
        .map_err(|_| AppError::new(ErrorCode::Io, "The data folder could not be shown."))
}

/// `data_reset`: deletes collections, environments, history, and the tab
/// session; settings are kept.
#[tauri::command]
pub async fn data_reset(state: State<'_, AppState>) -> Result<(), AppError> {
    db::data::reset(&state.db()).await
}
