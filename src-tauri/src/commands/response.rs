//! Response file commands (`response_save_body`,
//! `response_reveal_saved_file`, `ipc-contracts.md#response-files`).

use std::path::PathBuf;

use tauri::State;
use uuid::Uuid;

use crate::error::{AppError, ErrorCode};
use crate::models::response::SavedBody;
use crate::state::AppState;

fn parse_id(execution_id: &str) -> Result<Uuid, AppError> {
    Uuid::parse_str(execution_id)
        .map_err(|_| AppError::validation("executionId", "The execution id is not valid."))
}

/// `response_save_body`: copy the full body of an execution to `filePath`
/// (picked in the native save dialog).
#[tauri::command]
pub async fn response_save_body(
    state: State<'_, AppState>,
    execution_id: String,
    file_path: String,
) -> Result<SavedBody, AppError> {
    let id = parse_id(&execution_id)?;
    let store = state.body_store.clone();
    let target = PathBuf::from(file_path);
    tokio::task::spawn_blocking(move || store.save_body(&id, &target))
        .await
        .map_err(|_| AppError::internal("Saving the response failed unexpectedly."))?
}

/// `response_reveal_saved_file`: show the saved copy in the file manager.
/// Only the path Rust recorded is used.
#[tauri::command]
pub fn response_reveal_saved_file(
    state: State<'_, AppState>,
    execution_id: String,
) -> Result<(), AppError> {
    let id = parse_id(&execution_id)?;
    let path = state.body_store.saved_file(&id)?;
    tauri_plugin_opener::reveal_item_in_dir(path)
        .map_err(|_| AppError::new(ErrorCode::Io, "The file could not be shown in its folder."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn execution_ids_must_be_uuids() {
        let Err(error) = parse_id("nope") else {
            panic!("expected an error");
        };
        assert_eq!(error.code, ErrorCode::Validation);
        assert!(parse_id("0193a6f2-6b1e-4c3a-9d41-5f2e8b7c1b01").is_ok());
    }
}
