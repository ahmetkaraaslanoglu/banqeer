//! `postman_import` output (`ipc-contracts.md#import-and-export`, ADR-0018).

use serde::{Deserialize, Serialize};

use crate::models::collection::CollectionTree;

/// The collection created from a Postman file, plus what was skipped.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PostmanImport {
    pub collection: CollectionTree,
    /// Human-readable notes ("3 scripts"), never quoting the file.
    pub warnings: Vec<String>,
}
