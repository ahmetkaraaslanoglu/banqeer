//! HTTP commands (`http_execute`, `http_cancel`).

use tauri::State;

use crate::error::AppError;
use crate::http;
use crate::models::http::{ExecuteInput, HttpResponse};
use crate::models::request::RequestDraft;
use crate::state::AppState;

/// `http_execute`: send the current draft and return the response. Rejects
/// with `cancelled` when `http_cancel` is called for the same id.
#[tauri::command]
pub async fn http_execute(
    state: State<'_, AppState>,
    execution_id: String,
    request: RequestDraft,
    environment_id: Option<String>,
    request_id: Option<String>,
) -> Result<HttpResponse, AppError> {
    let input = ExecuteInput {
        execution_id,
        request,
        environment_id,
        request_id,
    };
    http::execute(&state, input).await
}

/// `http_cancel`: abort an execution; unknown or finished ids are a no-op.
#[tauri::command]
pub fn http_cancel(state: State<'_, AppState>, execution_id: String) -> Result<(), AppError> {
    http::cancel(&state.executions, &execution_id);
    Ok(())
}
