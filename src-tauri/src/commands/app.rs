//! App-level commands.

use crate::error::AppError;
use crate::models::app::AppInfo;

/// `app_info`: product name and version of the running app.
#[tauri::command]
pub fn app_info(app: tauri::AppHandle) -> Result<AppInfo, AppError> {
    Ok(AppInfo::from_package_info(app.package_info()))
}
