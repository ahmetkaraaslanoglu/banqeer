//! Local workspaces (ADR-0021, `ipc-contracts.md#workspaces`).

use tauri::State;

use crate::error::AppError;
use crate::models::workspace::WorkspaceList;
use crate::state::AppState;

/// `workspace_list`: every workspace and the active one.
#[tauri::command]
pub async fn workspace_list(state: State<'_, AppState>) -> Result<WorkspaceList, AppError> {
    Ok(state.list_workspaces().await)
}

/// `workspace_create`: a new, empty workspace, made active.
#[tauri::command]
pub async fn workspace_create(
    state: State<'_, AppState>,
    name: String,
) -> Result<WorkspaceList, AppError> {
    state.create_workspace(&name).await
}

/// `workspace_rename`: rename a workspace.
#[tauri::command]
pub async fn workspace_rename(
    state: State<'_, AppState>,
    id: String,
    name: String,
) -> Result<WorkspaceList, AppError> {
    state.rename_workspace(&id, &name).await
}

/// `workspace_delete`: delete a workspace and its data (not Default).
#[tauri::command]
pub async fn workspace_delete(
    state: State<'_, AppState>,
    id: String,
) -> Result<WorkspaceList, AppError> {
    state.delete_workspace(&id).await
}

/// `workspace_switch`: make another workspace active.
#[tauri::command]
pub async fn workspace_switch(
    state: State<'_, AppState>,
    id: String,
) -> Result<WorkspaceList, AppError> {
    state.switch_workspace(&id).await
}
