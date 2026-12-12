//! `openapi_import` / `openapi_export` outputs
//! (`ipc-contracts.md#import-and-export`, ADR-0019).

use serde::{Deserialize, Serialize};

use crate::models::collection::CollectionTree;
use crate::models::environment::Environment;

/// The collection and environment created from an OpenAPI document.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OpenApiImport {
    pub collection: CollectionTree,
    /// The environment holding `baseUrl`; `null` if it could not be created.
    pub environment: Option<Environment>,
    /// Human-readable notes ("2 callbacks"), never quoting the file.
    pub warnings: Vec<String>,
}

/// What an export could not write.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OpenApiExport {
    pub warnings: Vec<String>,
}
