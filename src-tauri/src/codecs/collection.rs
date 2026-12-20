//! banqeer collection file, JSON format v1 (ADR-0010,
//! `ipc-contracts.md#import-and-export`).
//!
//! The file has no ids, timestamps, or sort orders: array order is the order
//! and import creates new ids. Saved drafts can contain secrets (ADR-0008):
//! never log these types, and error messages never quote the file.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{AppError, ErrorCode};
use crate::models::collection::normalize_description;
use crate::models::http::ResponseHeader;
use crate::models::request::RequestDraft;

/// Value of the `format` header field.
pub const FORMAT: &str = "banqeer.collection";
/// The file format version this build writes. Version 2 (ADR-0020) adds
/// folder descriptions, request descriptions (in the draft), and saved
/// examples; this build also reads version 1.
pub const VERSION: u32 = 2;
/// Deepest folder nesting a file may have (top-level folders are depth 1).
pub const MAX_FOLDER_DEPTH: usize = 32;

/// The whole file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CollectionFile {
    pub format: String,
    pub version: u32,
    pub collection: FileCollection,
}

impl CollectionFile {
    /// A file with the current header around `collection`.
    pub fn new(collection: FileCollection) -> Self {
        Self {
            format: FORMAT.to_owned(),
            version: VERSION,
            collection,
        }
    }
}

/// A collection with its contents.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FileCollection {
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    pub folders: Vec<FileFolder>,
    pub requests: Vec<FileRequest>,
}

/// A folder with its contents.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FileFolder {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub folders: Vec<FileFolder>,
    pub requests: Vec<FileRequest>,
}

/// A saved request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FileRequest {
    pub name: String,
    pub request: RequestDraft,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub examples: Vec<FileExample>,
}

/// A saved example response (ADR-0020); no ids or timestamps.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FileExample {
    pub name: String,
    pub status_code: u16,
    #[serde(default)]
    pub status_text: Option<String>,
    #[serde(default)]
    pub headers: Vec<ResponseHeader>,
    #[serde(default)]
    pub content_type: Option<String>,
    #[serde(default)]
    pub body: String,
}

fn not_a_collection() -> AppError {
    AppError::new(ErrorCode::Parse, "The file is not a banqeer collection.")
}

fn newer_version() -> AppError {
    AppError::new(
        ErrorCode::Parse,
        "This collection file was made by a newer version of banqeer.",
    )
}

fn too_deep() -> AppError {
    AppError::new(
        ErrorCode::Parse,
        "The collection file is too deeply nested.",
    )
}

fn unnamed() -> AppError {
    AppError::new(
        ErrorCode::Parse,
        "The collection file has an item without a name.",
    )
}

/// The file as pretty-printed UTF-8 JSON with a trailing newline.
pub fn encode(file: &CollectionFile) -> Result<Vec<u8>, AppError> {
    let mut bytes = serde_json::to_vec_pretty(file)
        .map_err(|_| AppError::internal("Could not encode the collection."))?;
    bytes.push(b'\n');
    Ok(bytes)
}

/// Reads a collection file. The header is checked first, so a newer version
/// with new fields reports "newer version". Names are trimmed and the
/// description normalized; every failure is `parse`.
pub fn decode(bytes: &[u8]) -> Result<FileCollection, AppError> {
    let value: Value = serde_json::from_slice(bytes).map_err(|_| not_a_collection())?;
    if value.get("format").and_then(Value::as_str) != Some(FORMAT) {
        return Err(not_a_collection());
    }
    match value.get("version").and_then(Value::as_u64) {
        Some(version) if version > u64::from(VERSION) => return Err(newer_version()),
        Some(1 | 2) => {}
        _ => return Err(not_a_collection()),
    }
    let file: CollectionFile = serde_json::from_value(value).map_err(|_| not_a_collection())?;
    let mut collection = file.collection;
    collection.name = trimmed_name(&collection.name)?;
    collection.description = normalize_description(collection.description.as_deref());
    normalize_requests(&mut collection.requests)?;
    normalize_folders(&mut collection.folders, 1)?;
    Ok(collection)
}

fn trimmed_name(name: &str) -> Result<String, AppError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(unnamed());
    }
    Ok(trimmed.to_owned())
}

fn normalize_requests(requests: &mut [FileRequest]) -> Result<(), AppError> {
    for request in requests {
        request.name = trimmed_name(&request.name)?;
        request.request.description = normalize_description(request.request.description.as_deref());
        for example in &mut request.examples {
            let name = example.name.trim();
            example.name = if name.is_empty() {
                "Example".to_owned()
            } else {
                name.to_owned()
            };
        }
    }
    Ok(())
}

fn normalize_folders(folders: &mut [FileFolder], depth: usize) -> Result<(), AppError> {
    if folders.is_empty() {
        return Ok(());
    }
    if depth > MAX_FOLDER_DEPTH {
        return Err(too_deep());
    }
    for folder in folders {
        folder.name = trimmed_name(&folder.name)?;
        folder.description = normalize_description(folder.description.as_deref());
        normalize_requests(&mut folder.requests)?;
        normalize_folders(&mut folder.folders, depth + 1)?;
    }
    Ok(())
}

#[cfg(test)]
#[path = "collection_tests.rs"]
mod tests;
