//! Tab session commands (`tabs_load`, `tabs_save`).

use tauri::State;

use crate::db;
use crate::error::AppError;
use crate::models::tab::TabState;
use crate::state::AppState;

/// `tabs_load`: the saved tab session, in order.
#[tauri::command]
pub async fn tabs_load(state: State<'_, AppState>) -> Result<Vec<TabState>, AppError> {
    db::tabs::load(&state.db()).await
}

/// `tabs_save`: replace the saved tab session.
#[tauri::command]
pub async fn tabs_save(state: State<'_, AppState>, tabs: Vec<TabState>) -> Result<(), AppError> {
    db::tabs::save(&state.db(), &tabs).await
}
