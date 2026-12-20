//! Collection, folder, and saved request types
//! (`ipc-contracts.md#shared-types`, `#collections-folders-requests`).
//!
//! Saved drafts can contain secrets (ADR-0008): never log these types or
//! print their `Debug` output.

use serde::{Deserialize, Serialize};

use crate::error::AppError;
use crate::models::request::{HttpMethod, RequestDraft};

/// A top-level collection without its contents.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Collection {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

/// A folder without its contents.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Folder {
    pub id: String,
    pub collection_id: String,
    /// `None` at the top level of the collection.
    pub parent_folder_id: Option<String>,
    pub name: String,
    /// Markdown; `None` when empty (ADR-0020).
    #[serde(default)]
    pub description: Option<String>,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

/// A saved request with its full draft.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SavedRequest {
    pub id: String,
    pub collection_id: String,
    /// `None` at the collection root.
    pub folder_id: Option<String>,
    pub name: String,
    pub sort_order: i64,
    pub draft: RequestDraft,
    pub created_at: String,
    pub updated_at: String,
}

/// A request as shown in the tree (no draft).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RequestSummary {
    pub id: String,
    pub name: String,
    pub method: HttpMethod,
    pub sort_order: i64,
}

/// A folder with its sub-folders and requests. The `Folder` fields are
/// written out (not `#[serde(flatten)]`) because flatten does not work with
/// `deny_unknown_fields`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FolderNode {
    pub id: String,
    pub collection_id: String,
    pub parent_folder_id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
    pub folders: Vec<FolderNode>,
    pub requests: Vec<RequestSummary>,
}

impl FolderNode {
    pub fn new(folder: Folder) -> Self {
        Self {
            id: folder.id,
            collection_id: folder.collection_id,
            parent_folder_id: folder.parent_folder_id,
            name: folder.name,
            description: folder.description,
            sort_order: folder.sort_order,
            created_at: folder.created_at,
            updated_at: folder.updated_at,
            folders: Vec::new(),
            requests: Vec::new(),
        }
    }
}

/// A collection with its top-level folders and requests (see `FolderNode`
/// for why the fields are written out).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CollectionTree {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
    pub folders: Vec<FolderNode>,
    pub requests: Vec<RequestSummary>,
}

impl CollectionTree {
    pub fn new(collection: Collection) -> Self {
        Self {
            id: collection.id,
            name: collection.name,
            description: collection.description,
            sort_order: collection.sort_order,
            created_at: collection.created_at,
            updated_at: collection.updated_at,
            folders: Vec::new(),
            requests: Vec::new(),
        }
    }
}

/// Which kind of tree item `item_move` moves.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ItemKind {
    Folder,
    Request,
}

/// The `input` argument of `request_save`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveRequestInput {
    /// `None` creates a new request.
    #[serde(default)]
    pub id: Option<String>,
    pub collection_id: String,
    #[serde(default)]
    pub folder_id: Option<String>,
    pub name: String,
    pub draft: RequestDraft,
}

/// The `input` argument of `item_move`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MoveItemInput {
    pub kind: ItemKind,
    pub id: String,
    pub target_collection_id: String,
    /// `None` moves to the collection root.
    #[serde(default)]
    pub target_folder_id: Option<String>,
    /// Position within the target list of the moved kind; larger values
    /// place the item last.
    pub index: u32,
}

/// The trimmed name; `validation` (`field = "name"`) when it is empty.
pub fn normalize_name(name: &str) -> Result<String, AppError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::validation("name", "The name is required."));
    }
    Ok(trimmed.to_owned())
}

/// Longest description accepted, in bytes (ADR-0020).
pub const MAX_DESCRIPTION_BYTES: usize = 64 * 1024;

/// The normalized description, or a `validation` error on `field` when it is
/// longer than [`MAX_DESCRIPTION_BYTES`].
pub fn checked_description(
    description: Option<&str>,
    field: &str,
) -> Result<Option<String>, crate::error::AppError> {
    let normalized = normalize_description(description);
    if normalized
        .as_ref()
        .is_some_and(|text| text.len() > MAX_DESCRIPTION_BYTES)
    {
        return Err(crate::error::AppError::validation(
            field,
            "The description is too long (64 KB at most).",
        ));
    }
    Ok(normalized)
}

/// The trimmed description; empty or missing becomes `None`.
pub fn normalize_description(description: Option<&str>) -> Option<String> {
    description
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn names_are_trimmed_and_required() {
        assert_eq!(normalize_name("  API  ").unwrap(), "API");
        let error = normalize_name("   ").unwrap_err();
        assert_eq!(error.code, crate::error::ErrorCode::Validation);
        assert_eq!(normalize_description(Some("  ")), None);
        assert_eq!(normalize_description(None), None);
        assert_eq!(normalize_description(Some(" d ")).as_deref(), Some("d"));
    }

    #[test]
    fn tree_serializes_flat_in_camel_case() {
        let mut tree = CollectionTree::new(Collection {
            id: "c".into(),
            name: "C".into(),
            description: None,
            sort_order: 0,
            created_at: "t".into(),
            updated_at: "t".into(),
        });
        tree.folders.push(FolderNode::new(Folder {
            id: "f".into(),
            collection_id: "c".into(),
            parent_folder_id: None,
            name: "F".into(),
            sort_order: 1,
            created_at: "t".into(),
            updated_at: "t".into(),
            description: None,
        }));
        tree.requests.push(RequestSummary {
            id: "r".into(),
            name: "R".into(),
            method: HttpMethod::Post,
            sort_order: 0,
        });
        let value = serde_json::to_value(&tree).unwrap();
        assert_eq!(
            value,
            json!({
                "id": "c", "name": "C", "description": null, "sortOrder": 0,
                "createdAt": "t", "updatedAt": "t",
                "folders": [{
                    "id": "f", "collectionId": "c", "parentFolderId": null, "name": "F",
                    "description": null, "sortOrder": 1, "createdAt": "t", "updatedAt": "t",
                    "folders": [], "requests": []
                }],
                "requests": [{ "id": "r", "name": "R", "method": "POST", "sortOrder": 0 }]
            })
        );
        let back: CollectionTree = serde_json::from_value(value).unwrap();
        assert_eq!(back, tree);
    }

    #[test]
    fn inputs_use_contract_names_and_reject_unknown_fields() {
        let draft = serde_json::to_value(RequestDraft::default()).unwrap();
        let input: SaveRequestInput = serde_json::from_value(json!({
            "collectionId": "c", "name": "n", "draft": draft
        }))
        .unwrap();
        assert_eq!(input.id, None);
        assert_eq!(input.folder_id, None);
        assert!(
            serde_json::from_value::<SaveRequestInput>(json!({
                "collectionId": "c", "name": "n", "draft": draft, "extra": 1
            }))
            .is_err()
        );

        let moved: MoveItemInput = serde_json::from_value(json!({
            "kind": "folder", "id": "f", "targetCollectionId": "c",
            "targetFolderId": null, "index": 2
        }))
        .unwrap();
        assert_eq!(moved.kind, ItemKind::Folder);
        assert_eq!(moved.index, 2);
        assert!(
            serde_json::from_value::<MoveItemInput>(json!({
                "kind": "tab", "id": "f", "targetCollectionId": "c", "index": 0
            }))
            .is_err()
        );
    }
}
