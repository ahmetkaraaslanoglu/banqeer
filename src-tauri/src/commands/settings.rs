//! Settings commands (`settings_get`, `settings_update`).

use tauri::State;

use crate::error::AppError;
use crate::models::settings::HttpSettings;
use crate::state::AppState;

/// `settings_get`: the current HTTP settings (always equal to what was last
/// persisted, or the defaults).
#[tauri::command]
pub fn settings_get(state: State<'_, AppState>) -> Result<HttpSettings, AppError> {
    state.http.settings()
}

/// `settings_update`: validate, persist, and apply new HTTP settings.
/// Changing redirect or TLS settings rebuilds the shared client.
#[tauri::command]
pub async fn settings_update(
    state: State<'_, AppState>,
    settings: HttpSettings,
) -> Result<HttpSettings, AppError> {
    state.update_http_settings(settings).await
}
