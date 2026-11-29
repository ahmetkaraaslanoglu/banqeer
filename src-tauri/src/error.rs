//! `AppError`: the single error type returned by every IPC command.
//!
//! Serialized shape (see `docs/architecture/ipc-contracts.md`):
//! `{ code, message, details? }`. Messages are safe to display and never
//! contain header values, bodies, or variable values.

use serde::Serialize;
use serde_json::{Map, Value};

/// Error category. Serialized in `snake_case`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    Validation,
    NotFound,
    Conflict,
    Database,
    Network,
    Cancelled,
    Io,
    Parse,
    Internal,
}

impl ErrorCode {
    /// Every error code, in contract order. Used by the contract fixtures.
    pub const ALL: [ErrorCode; 9] = [
        ErrorCode::Validation,
        ErrorCode::NotFound,
        ErrorCode::Conflict,
        ErrorCode::Database,
        ErrorCode::Network,
        ErrorCode::Cancelled,
        ErrorCode::Io,
        ErrorCode::Parse,
        ErrorCode::Internal,
    ];
}

/// `details.kind` for `ErrorCode::Network`. Serialized in `camelCase`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum NetworkErrorKind {
    Dns,
    Connect,
    Tls,
    Timeout,
    TooManyRedirects,
    BodyTooLarge,
    Other,
}

/// The error value every command returns in its `Err` case.
#[derive(Debug, Clone, PartialEq, thiserror::Error, Serialize)]
#[serde(rename_all = "camelCase")]
#[error("{message}")]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<Map<String, Value>>,
}

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            details: None,
        }
    }

    /// Input rejected by Rust; `details.field` names the offending field.
    pub fn validation(field: impl Into<String>, message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Validation, message).with_detail("field", field.into())
    }

    /// Network failure; `details.kind` classifies it.
    pub fn network(kind: NetworkErrorKind, message: impl Into<String>) -> Self {
        let kind = serde_json::to_value(kind).unwrap_or(Value::Null);
        Self::new(ErrorCode::Network, message).with_detail("kind", kind)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Internal, message)
    }

    pub fn with_detail(mut self, key: impl Into<String>, value: impl Into<Value>) -> Self {
        self.details
            .get_or_insert_with(Map::new)
            .insert(key.into(), value.into());
        self
    }
}

// Conversions use fixed messages: the source error text may contain paths or
// data and is not forwarded to the webview.

impl From<sqlx::Error> for AppError {
    fn from(_: sqlx::Error) -> Self {
        Self::new(ErrorCode::Database, "A database error occurred.")
    }
}

impl From<sqlx::migrate::MigrateError> for AppError {
    fn from(_: sqlx::migrate::MigrateError) -> Self {
        Self::new(ErrorCode::Database, "Database migration failed.")
    }
}

impl From<std::io::Error> for AppError {
    fn from(_: std::io::Error) -> Self {
        Self::new(ErrorCode::Io, "A file system error occurred.")
    }
}

impl From<tauri::Error> for AppError {
    fn from(_: tauri::Error) -> Self {
        Self::internal("An internal error occurred.")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn serializes_code_message_and_omits_empty_details() {
        let value = serde_json::to_value(AppError::new(ErrorCode::NotFound, "Missing.")).unwrap();
        assert_eq!(value, json!({ "code": "not_found", "message": "Missing." }));
    }

    #[test]
    fn network_error_carries_camel_case_kind() {
        let value = serde_json::to_value(AppError::network(
            NetworkErrorKind::TooManyRedirects,
            "Too many redirects.",
        ))
        .unwrap();
        assert_eq!(
            value,
            json!({
                "code": "network",
                "message": "Too many redirects.",
                "details": { "kind": "tooManyRedirects" }
            })
        );
    }

    #[test]
    fn validation_error_names_the_field() {
        let value = serde_json::to_value(AppError::validation("url", "URL is required.")).unwrap();
        assert_eq!(value["details"], json!({ "field": "url" }));
    }

    #[test]
    fn io_error_message_does_not_leak_source_text() {
        let source = std::io::Error::other("/secret/path/token.txt");
        let error = AppError::from(source);
        assert_eq!(error.code, ErrorCode::Io);
        assert!(!error.message.contains("secret"));
    }
}
