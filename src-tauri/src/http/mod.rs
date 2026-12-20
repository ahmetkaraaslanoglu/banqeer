//! HTTP execution engine (ADR-0006): `execute()` runs the request lifecycle
//! of `system-overview.md` section 3. Nothing here logs URLs, header values,
//! bodies, file paths, or variable values; `reqwest::Error` text (which
//! contains the URL) is never logged or forwarded.

pub mod auth;
pub mod body_store;
pub mod build;
pub mod client;
pub mod executions;
pub mod response;

use std::error::Error as _;
use std::time::Instant;

use reqwest::header::HeaderMap;
use uuid::Uuid;

use crate::db;
use crate::error::{AppError, ErrorCode, NetworkErrorKind};
use crate::http::body_store::BodyStore;
use crate::http::executions::Executions;
use crate::http::response::ReadBody;
use crate::models::history::{HistoryOutcome, NewHistoryEntry};
use crate::models::http::{ExecuteInput, HttpResponse};
use crate::state::AppState;
use crate::variables::resolve_draft;

/// Maps a `reqwest` error to a `network` error with a fixed message.
pub fn map_reqwest_error(error: reqwest::Error) -> AppError {
    let (kind, message) = if error.is_timeout() {
        (NetworkErrorKind::Timeout, "The request timed out.")
    } else if error.is_redirect() {
        (NetworkErrorKind::TooManyRedirects, "Too many redirects.")
    } else if error.is_dns() {
        (
            NetworkErrorKind::Dns,
            "The host name could not be resolved.",
        )
    } else if error.is_connect() && has_tls_cause(&error) {
        (NetworkErrorKind::Tls, "The secure connection (TLS) failed.")
    } else if error.is_connect() {
        (
            NetworkErrorKind::Connect,
            "Could not connect to the server.",
        )
    } else {
        (NetworkErrorKind::Other, "The request failed.")
    };
    AppError::network(kind, message)
}

/// Whether a cause in the source chain is a TLS or certificate failure. Only
/// the causes are inspected (the top-level text contains the URL).
fn has_tls_cause(error: &reqwest::Error) -> bool {
    let mut source = error.source();
    while let Some(cause) = source {
        let text = cause.to_string().to_ascii_lowercase();
        if text.contains("certificate") || text.contains("tls") || text.contains("handshake") {
            return true;
        }
        source = cause.source();
    }
    false
}

/// What the spawned task returns.
struct Completed {
    status: reqwest::StatusCode,
    headers: HeaderMap,
    body: ReadBody,
}

/// Removes the registry entry, aborts the task, and deletes the body file
/// unless the execution completed, whenever `execute` returns or is dropped.
struct ExecutionGuard<'a> {
    executions: &'a Executions,
    store: &'a BodyStore,
    key: String,
    id: Uuid,
    completed: bool,
}

impl Drop for ExecutionGuard<'_> {
    fn drop(&mut self) {
        if let Some(handle) = self.executions.remove(&self.key) {
            handle.abort();
        }
        if !self.completed {
            self.store.discard(&self.id);
        }
    }
}

/// Runs `http_execute`: resolve, build, send in a cancellable task, read the
/// body into the body store, record history, and build the response.
pub async fn execute(state: &AppState, input: ExecuteInput) -> Result<HttpResponse, AppError> {
    execute_with_limit(state, input, response::BODY_LIMIT).await
}

/// [`execute`] with a custom body limit (tests).
pub async fn execute_with_limit(
    state: &AppState,
    input: ExecuteInput,
    body_limit: u64,
) -> Result<HttpResponse, AppError> {
    let id = Uuid::parse_str(&input.execution_id)
        .map_err(|_| AppError::validation("executionId", "The execution id is not valid."))?;
    let key = id.hyphenated().to_string();

    // Reserve first so a cancel that arrives while the request is being
    // built is honored as soon as the task starts.
    if !state.executions.reserve(&key) {
        return Err(AppError::validation(
            "executionId",
            "This execution id is already in use.",
        ));
    }
    let mut guard = ExecutionGuard {
        executions: &state.executions,
        store: &state.body_store,
        key: key.clone(),
        id,
        completed: false,
    };

    let variables =
        db::environments::load_variables(&state.db(), input.environment_id.as_deref()).await?;
    let resolved = resolve_draft(&input.request, &variables);
    let (settings, client) = state.http.snapshot()?;
    let request = build::build_request(&client, &resolved.value, settings.timeout_ms).await?;

    let path = state.body_store.path_for(&id);
    let task = tokio::spawn(async move {
        let started = Instant::now();
        let result = send(client, request, &path, body_limit).await;
        let duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
        (result, duration_ms)
    });
    state.executions.attach(&key, task.abort_handle());

    let (result, duration_ms) = match task.await {
        Ok(finished) => finished,
        Err(join) if join.is_cancelled() => {
            return Err(AppError::new(
                ErrorCode::Cancelled,
                "The request was cancelled.",
            ));
        }
        Err(_) => return Err(AppError::internal("The request failed unexpectedly.")),
    };

    let completed = match result {
        Ok(completed) => completed,
        Err(error) => {
            // The request was sent (or attempted): record the failure.
            record_history(
                state,
                &input,
                HistoryOutcome::Failure {
                    error: &error,
                    duration_ms,
                },
            )
            .await;
            return Err(error);
        }
    };

    guard.completed = true;
    state.body_store.register(id, completed.body.size);

    let content_type = response::content_type(&completed.headers);
    let headers = response::header_list(&completed.headers);
    let body = response::classify(
        content_type.as_deref(),
        &completed.body.preview,
        completed.body.size,
    );
    let status = completed.status.as_u16();
    let status_text = completed
        .status
        .canonical_reason()
        .unwrap_or_default()
        .to_owned();

    let history_entry_id = record_history(
        state,
        &input,
        HistoryOutcome::Response {
            status,
            status_text: &status_text,
            duration_ms,
            size_bytes: completed.body.size,
            headers: &headers,
            content_type: content_type.as_deref(),
            body: &body,
        },
    )
    .await;

    Ok(HttpResponse {
        execution_id: input.execution_id,
        status,
        status_text,
        headers,
        content_type,
        body,
        size_bytes: completed.body.size,
        duration_ms,
        unresolved_variables: resolved.unresolved,
        tls_verification_disabled: !settings.verify_tls,
        history_entry_id,
    })
}

/// Sends the request and reads the body into `path`.
async fn send(
    client: reqwest::Client,
    request: reqwest::Request,
    path: &std::path::Path,
    body_limit: u64,
) -> Result<Completed, AppError> {
    let mut response = client.execute(request).await.map_err(map_reqwest_error)?;
    let status = response.status();
    let headers = response.headers().clone();
    let body = response::read_body(&mut response, path, body_limit).await?;
    Ok(Completed {
        status,
        headers,
        body,
    })
}

/// Writes the history entry for an execution that reached the send step.
/// A failure is logged without values and yields `None`; it never changes
/// the execution result.
async fn record_history(
    state: &AppState,
    input: &ExecuteInput,
    outcome: HistoryOutcome<'_>,
) -> Option<String> {
    let entry = NewHistoryEntry {
        request_id: input.request_id.as_deref(),
        environment_id: input.environment_id.as_deref(),
        request: &input.request,
        outcome,
    };
    // The limit is read per execution; 0 records nothing (ADR-0016).
    let limit = match db::settings::get_data(&state.settings_db).await {
        Ok(settings) => settings.history_limit,
        Err(_) => crate::models::settings::DEFAULT_HISTORY_LIMIT,
    };
    if limit == 0 {
        return None;
    }
    match db::history::insert_with_limit(&state.db(), &entry, i64::from(limit)).await {
        Ok(id) => Some(id),
        Err(_) => {
            log::warn!("history: could not record an execution");
            None
        }
    }
}

/// Runs `http_cancel`: aborts the execution; unknown ids are a no-op.
pub fn cancel(executions: &Executions, execution_id: &str) {
    let key = Uuid::parse_str(execution_id)
        .map(|id| id.hyphenated().to_string())
        .unwrap_or_else(|_| execution_id.to_owned());
    executions.cancel(&key);
}

#[cfg(test)]
mod execute_tests;
