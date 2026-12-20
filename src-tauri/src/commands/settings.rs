//! Settings commands: HTTP (`settings_get`, `settings_update`) and interface
//! (`ui_settings_get`, `ui_settings_update`, ADR-0013).

use tauri::{AppHandle, Manager, State};

use crate::db;
use crate::error::AppError;
use crate::models::settings::{HttpSettings, Theme, UiSettings};
use crate::state::AppState;

/// Label of the only window (`tauri.conf.json`, `capabilities/default.json`).
pub const MAIN_WINDOW: &str = "main";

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

/// `ui_settings_get`: the stored interface settings, or the defaults.
#[tauri::command]
pub async fn ui_settings_get(state: State<'_, AppState>) -> Result<UiSettings, AppError> {
    db::settings::get_ui(&state.settings_db).await
}

/// `ui_settings_update`: persist, then apply the theme to the main window.
/// A failure to set the window theme is logged; the setting stays stored.
#[tauri::command]
pub async fn ui_settings_update(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: UiSettings,
) -> Result<UiSettings, AppError> {
    db::settings::update_ui(&state.settings_db, &settings).await?;
    apply_window_theme(&app, settings.theme);
    Ok(settings)
}

/// The native window theme for a choice; `None` follows the system.
pub fn window_theme(theme: Theme) -> Option<tauri::Theme> {
    match theme {
        Theme::Light => Some(tauri::Theme::Light),
        Theme::Dark => Some(tauri::Theme::Dark),
        Theme::System => None,
    }
}

/// Sets the main window theme (title bar and the webview's
/// `prefers-color-scheme`); failures are logged only.
pub fn apply_window_theme<M: Manager<tauri::Wry>>(manager: &M, theme: Theme) {
    let Some(window) = manager.get_webview_window(MAIN_WINDOW) else {
        log::warn!("theme: main window not found");
        return;
    };
    if window.set_theme(window_theme(theme)).is_err() {
        log::warn!("theme: the window theme could not be set");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_choices_to_window_themes() {
        assert_eq!(window_theme(Theme::Light), Some(tauri::Theme::Light));
        assert_eq!(window_theme(Theme::Dark), Some(tauri::Theme::Dark));
        assert_eq!(window_theme(Theme::System), None);
    }
}

/// `update_check`: compare the running version with the latest release on
/// GitHub (ADR-0022).
#[tauri::command]
pub async fn update_check(app: tauri::AppHandle) -> Result<crate::update::UpdateInfo, AppError> {
    let version = app.package_info().version.to_string();
    crate::update::check(&version).await
}

/// `update_settings_get`: the update check settings.
#[tauri::command]
pub async fn update_settings_get(
    state: State<'_, AppState>,
) -> Result<crate::models::settings::UpdateSettings, AppError> {
    db::settings::get_update(&state.settings_db).await
}

/// `update_settings_update`: replace the update check settings.
#[tauri::command]
pub async fn update_settings_update(
    state: State<'_, AppState>,
    settings: crate::models::settings::UpdateSettings,
) -> Result<crate::models::settings::UpdateSettings, AppError> {
    db::settings::update_update(&state.settings_db, &settings).await?;
    Ok(settings)
}
