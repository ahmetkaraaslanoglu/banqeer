//! `http_execute` input and output (`ipc-contracts.md#http`).
//!
//! Requests and responses can contain secrets (ADR-0008): never log these
//! types or print their `Debug` output.

use serde::{Deserialize, Serialize};

use crate::models::request::RequestDraft;

/// The arguments of `http_execute`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExecuteInput {
    /// Frontend-generated UUID, so the request can be cancelled at once.
    pub execution_id: String,
    /// The current (unsaved) draft of the tab.
    pub request: RequestDraft,
    /// Environment whose enabled variables are resolved; `None` resolves
    /// nothing.
    pub environment_id: Option<String>,
    /// Saved request the draft came from (used by history, task 0007).
    pub request_id: Option<String>,
}

/// One response header; duplicates are kept as separate entries.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResponseHeader {
    pub key: String,
    pub value: String,
}

/// Inline body preview, tagged by `kind`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum ResponseBody {
    /// Decoded text, at most 2 MiB of the body.
    Text { text: String, truncated: bool },
    /// Not sent inline; saved through the body store. An empty struct
    /// variant so unknown fields are rejected (see `RequestBody::None`).
    Binary {},
}

/// The result of a completed execution (any HTTP status).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HttpResponse {
    pub execution_id: String,
    pub status: u16,
    pub status_text: String,
    pub headers: Vec<ResponseHeader>,
    pub content_type: Option<String>,
    pub body: ResponseBody,
    /// Full decoded body size in bytes.
    pub size_bytes: u64,
    pub duration_ms: u64,
    /// Names left as `{{name}}`, each once, in order of first occurrence.
    pub unresolved_variables: Vec<String>,
    pub tls_verification_disabled: bool,
    /// The history entry written for this execution; `None` when that write
    /// failed (the response is still returned).
    pub history_entry_id: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn response_serializes_in_camel_case() {
        let response = HttpResponse {
            execution_id: "e".into(),
            status: 200,
            status_text: "OK".into(),
            headers: vec![ResponseHeader {
                key: "a".into(),
                value: "b".into(),
            }],
            content_type: None,
            body: ResponseBody::Binary {},
            size_bytes: 3,
            duration_ms: 4,
            unresolved_variables: vec!["x".into()],
            tls_verification_disabled: true,
            history_entry_id: None,
        };
        assert_eq!(
            serde_json::to_value(&response).unwrap(),
            json!({
                "executionId": "e", "status": 200, "statusText": "OK",
                "headers": [{ "key": "a", "value": "b" }],
                "contentType": null, "body": { "kind": "binary" },
                "sizeBytes": 3, "durationMs": 4, "unresolvedVariables": ["x"],
                "tlsVerificationDisabled": true, "historyEntryId": null
            })
        );
        let text = ResponseBody::Text {
            text: "hi".into(),
            truncated: false,
        };
        assert_eq!(
            serde_json::to_value(&text).unwrap(),
            json!({ "kind": "text", "text": "hi", "truncated": false })
        );
    }

    #[test]
    fn input_uses_the_contract_argument_names() {
        let input: ExecuteInput = serde_json::from_value(json!({
            "executionId": "e",
            "request": serde_json::to_value(RequestDraft::default()).unwrap(),
            "environmentId": null,
            "requestId": "r"
        }))
        .unwrap();
        assert_eq!(input.request_id.as_deref(), Some("r"));
        assert!(serde_json::from_value::<ExecuteInput>(json!({ "executionId": "e" })).is_err());
    }
}
