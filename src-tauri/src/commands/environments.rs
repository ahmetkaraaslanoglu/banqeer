//! Environment commands (`environment_list`, `environment_save`,
//! `environment_delete`, `environment_set_active`).

use tauri::State;

use crate::db;
use crate::error::AppError;
use crate::models::environment::Environment;
use crate::state::AppState;

/// `environment_list`: every environment with its variables.
#[tauri::command]
pub async fn environment_list(state: State<'_, AppState>) -> Result<Vec<Environment>, AppError> {
    db::environments::list(&state.db).await
}

/// `environment_save`: create (`id = null`) or update an environment and
/// replace its variables. `isActive` in the input is ignored.
#[tauri::command]
pub async fn environment_save(
    state: State<'_, AppState>,
    environment: Environment,
) -> Result<Environment, AppError> {
    db::environments::save(&state.db, &environment).await
}

/// `environment_delete`: delete an environment and its variables.
#[tauri::command]
pub async fn environment_delete(state: State<'_, AppState>, id: String) -> Result<(), AppError> {
    db::environments::delete(&state.db, &id).await
}

/// `environment_set_active`: make `id` the active environment, or clear it
/// with `null`.
#[tauri::command]
pub async fn environment_set_active(
    state: State<'_, AppState>,
    id: Option<String>,
) -> Result<(), AppError> {
    db::environments::set_active(&state.db, id.as_deref()).await
}
