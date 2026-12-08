//! History types (`ipc-contracts.md#shared-types`), returned by
//! `history_list` and `history_get`.
//!
//! Entries hold unresolved drafts and response data that can contain
//! secrets (ADR-0008): never log these types or print their `Debug` output.

use serde::{Deserialize, Serialize};

use crate::error::AppError;
use crate::models::http::{ResponseBody, ResponseHeader};
use crate::models::request::{HttpMethod, RequestDraft};

/// One row of the history list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoryEntrySummary {
    pub id: String,
    pub method: HttpMethod,
    /// Unresolved URL as typed in the editor.
    pub url: String,
    /// `None` when the execution failed.
    pub status_code: Option<u16>,
    pub duration_ms: Option<u64>,
    /// `AppError.code` when the execution failed.
    pub error_code: Option<String>,
    pub created_at: String,
}

/// A full history entry (summary fields flattened).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoryEntry {
    pub id: String,
    pub method: HttpMethod,
    pub url: String,
    pub status_code: Option<u16>,
    pub duration_ms: Option<u64>,
    pub error_code: Option<String>,
    pub created_at: String,
    pub request_id: Option<String>,
    pub environment_id: Option<String>,
    /// The draft as sent from the editor, before variable resolution.
    pub request: RequestDraft,
    pub status_text: Option<String>,
    pub size_bytes: Option<u64>,
    pub response_headers: Option<Vec<ResponseHeader>>,
    pub content_type: Option<String>,
    /// Text bodies only, at most 1 MiB; `None` for binary bodies and failures.
    pub response_body: Option<String>,
    pub response_body_truncated: bool,
    pub error_message: Option<String>,
}

/// What an execution produced, for the history insert.
pub enum HistoryOutcome<'a> {
    Response {
        status: u16,
        status_text: &'a str,
        duration_ms: u64,
        size_bytes: u64,
        headers: &'a [ResponseHeader],
        content_type: Option<&'a str>,
        body: &'a ResponseBody,
    },
    Failure {
        error: &'a AppError,
        duration_ms: u64,
    },
}

/// Input of `db::history::insert` (not an IPC type).
pub struct NewHistoryEntry<'a> {
    pub request_id: Option<&'a str>,
    pub environment_id: Option<&'a str>,
    /// The unresolved draft.
    pub request: &'a RequestDraft,
    pub outcome: HistoryOutcome<'a>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn entry_serializes_flat_in_camel_case() {
        let entry = HistoryEntry {
            id: "h".into(),
            method: HttpMethod::Get,
            url: "{{base}}/a".into(),
            status_code: None,
            duration_ms: Some(3),
            error_code: Some("network".into()),
            created_at: "2026-12-02T10:00:00.000Z".into(),
            request_id: None,
            environment_id: Some("e".into()),
            request: RequestDraft::default(),
            status_text: None,
            size_bytes: None,
            response_headers: None,
            content_type: None,
            response_body: None,
            response_body_truncated: false,
            error_message: Some("Could not connect to the server.".into()),
        };
        let value = serde_json::to_value(&entry).unwrap();
        assert_eq!(value["statusCode"], json!(null));
        assert_eq!(value["errorCode"], json!("network"));
        assert_eq!(value["request"]["method"], json!("GET"));
        assert_eq!(value["responseBodyTruncated"], json!(false));
        assert_eq!(value.as_object().unwrap().len(), 17);
        let back: HistoryEntry = serde_json::from_value(value).unwrap();
        assert_eq!(back, entry);
    }
}
