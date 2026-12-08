//! `curl_import` output (`ipc-contracts.md#import-and-export`).
//!
//! The draft can contain secrets (ADR-0008): never log it.

use serde::{Deserialize, Serialize};

use crate::models::request::RequestDraft;

/// A draft built from a cURL command, plus the options that were ignored.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CurlImport {
    pub draft: RequestDraft,
    /// Human-readable notes naming ignored or unsupported options (never
    /// their values).
    pub warnings: Vec<String>,
}
