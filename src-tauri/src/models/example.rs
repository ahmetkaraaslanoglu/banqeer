//! Saved example responses of a request (ADR-0020,
//! `ipc-contracts.md#examples`).
//!
//! Example bodies can contain personal data or tokens from a real response:
//! never log them.

use serde::{Deserialize, Serialize};

use crate::models::http::ResponseHeader;

/// Largest example body, in bytes (like history, `db::history::MAX_BODY_BYTES`).
pub const MAX_EXAMPLE_BODY_BYTES: usize = 1024 * 1024;

/// A stored example.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RequestExample {
    pub id: String,
    pub request_id: String,
    pub name: String,
    pub status_code: u16,
    pub status_text: Option<String>,
    pub headers: Vec<ResponseHeader>,
    pub content_type: Option<String>,
    pub body: String,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

/// Input of `example_create`: a response to keep as an example of
/// `request_id`, placed last.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExampleInput {
    pub request_id: String,
    pub name: String,
    pub status_code: u16,
    #[serde(default)]
    pub status_text: Option<String>,
    pub headers: Vec<ResponseHeader>,
    #[serde(default)]
    pub content_type: Option<String>,
    pub body: String,
}
