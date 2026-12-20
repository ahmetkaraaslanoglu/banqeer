//! History commands (`history_list`, `history_get`, `history_delete`,
//! `history_clear`).

use tauri::State;

use crate::db;
use crate::error::AppError;
use crate::models::history::{HistoryEntry, HistoryEntrySummary};
use crate::state::AppState;

/// `history_list`: newest first; `before` is the id of the last entry of the
/// previous page.
#[tauri::command]
pub async fn history_list(
    state: State<'_, AppState>,
    limit: u32,
    before: Option<String>,
) -> Result<Vec<HistoryEntrySummary>, AppError> {
    db::history::list(&state.db(), limit, before.as_deref()).await
}

/// `history_get`: one full entry.
#[tauri::command]
pub async fn history_get(state: State<'_, AppState>, id: String) -> Result<HistoryEntry, AppError> {
    db::history::get(&state.db(), &id).await
}

/// `history_delete`: delete one entry.
#[tauri::command]
pub async fn history_delete(state: State<'_, AppState>, id: String) -> Result<(), AppError> {
    db::history::delete(&state.db(), &id).await
}

/// `history_clear`: delete every entry.
#[tauri::command]
pub async fn history_clear(state: State<'_, AppState>) -> Result<(), AppError> {
    db::history::clear(&state.db()).await
}
