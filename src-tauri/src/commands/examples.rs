//! Saved example responses (ADR-0020, `ipc-contracts.md#examples`).

use tauri::State;

use crate::db;
use crate::error::AppError;
use crate::models::example::{ExampleInput, RequestExample};
use crate::state::AppState;

/// `example_list`: the examples of a saved request, in order.
#[tauri::command]
pub async fn example_list(
    state: State<'_, AppState>,
    request_id: String,
) -> Result<Vec<RequestExample>, AppError> {
    db::examples::list(&state.db(), &request_id).await
}

/// `example_create`: keep a response as the last example of a request.
#[tauri::command]
pub async fn example_create(
    state: State<'_, AppState>,
    input: ExampleInput,
) -> Result<RequestExample, AppError> {
    db::examples::create(&state.db(), &input).await
}

/// `example_rename`: rename an example.
#[tauri::command]
pub async fn example_rename(
    state: State<'_, AppState>,
    id: String,
    name: String,
) -> Result<RequestExample, AppError> {
    db::examples::rename(&state.db(), &id, &name).await
}

/// `example_delete`: delete an example.
#[tauri::command]
pub async fn example_delete(state: State<'_, AppState>, id: String) -> Result<(), AppError> {
    db::examples::delete(&state.db(), &id).await
}
