//! `collections`, `folders`, and `requests` queries
//! (`database-schema.md#collections`, `ipc-contracts.md#collections-folders-requests`).
//!
//! Saved drafts can contain secrets (ADR-0008): nothing here logs names,
//! URLs, or drafts, and error messages never include them.

use std::collections::HashMap;

use sqlx::{SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::db::now_sql;
use crate::error::{AppError, ErrorCode};
use crate::models::collection::{
    Collection, CollectionTree, Folder, FolderNode, ItemKind, MoveItemInput, RequestSummary,
    SaveRequestInput, SavedRequest, checked_description, normalize_name,
};
use crate::models::request::{HttpMethod, RequestDraft};

type CollectionRow = (String, String, Option<String>, i64, String, String);
pub(super) type FolderRow = (
    String,
    String,
    Option<String>,
    String,
    Option<String>,
    i64,
    String,
    String,
);
type SummaryRow = (String, String, Option<String>, String, String, i64);
pub(super) type RequestRow = (
    String,
    String,
    Option<String>,
    String,
    String,
    String,
    String,
    String,
    String,
    String,
    i64,
    String,
    String,
    Option<String>,
);

/// Suffix appended to the name of a duplicated item.
pub const COPY_SUFFIX: &str = " Copy";

pub(super) fn collection_not_found() -> AppError {
    AppError::new(ErrorCode::NotFound, "The collection was not found.")
}

fn folder_not_found() -> AppError {
    AppError::new(ErrorCode::NotFound, "The folder was not found.")
}

fn request_not_found() -> AppError {
    AppError::new(ErrorCode::NotFound, "The request was not found.")
}

fn unreadable() -> AppError {
    AppError::new(ErrorCode::Database, "A saved request could not be read.")
}

pub(super) fn encode<T: serde::Serialize>(value: &T) -> Result<String, AppError> {
    serde_json::to_string(value).map_err(|_| AppError::internal("Could not encode a request."))
}

fn decode<T: serde::de::DeserializeOwned>(text: &str) -> Result<T, AppError> {
    serde_json::from_str(text).map_err(|_| unreadable())
}

fn parse_method(text: String) -> Result<HttpMethod, AppError> {
    serde_json::from_value(serde_json::Value::String(text)).map_err(|_| unreadable())
}

pub(super) fn new_id() -> String {
    Uuid::now_v7().to_string()
}

fn collection_from_row(row: CollectionRow) -> Collection {
    let (id, name, description, sort_order, created_at, updated_at) = row;
    Collection {
        id,
        name,
        description,
        sort_order,
        created_at,
        updated_at,
    }
}

pub(super) fn folder_from_row(row: FolderRow) -> Folder {
    let (
        id,
        collection_id,
        parent_folder_id,
        name,
        description,
        sort_order,
        created_at,
        updated_at,
    ) = row;
    Folder {
        id,
        collection_id,
        parent_folder_id,
        name,
        description,
        sort_order,
        created_at,
        updated_at,
    }
}

pub(super) fn request_from_row(row: RequestRow) -> Result<SavedRequest, AppError> {
    let (
        id,
        collection_id,
        folder_id,
        name,
        method,
        url,
        params,
        headers,
        body,
        auth,
        sort_order,
        created_at,
        updated_at,
        description,
    ) = row;
    Ok(SavedRequest {
        id,
        collection_id,
        folder_id,
        name,
        sort_order,
        draft: RequestDraft {
            method: parse_method(method)?,
            url,
            params: decode(&params)?,
            headers: decode(&headers)?,
            body: decode(&body)?,
            auth: decode(&auth)?,
            description,
        },
        created_at,
        updated_at,
    })
}

// ---------------------------------------------------------------------------
// Single-row reads
// ---------------------------------------------------------------------------

pub(super) async fn collection_in(
    conn: &mut SqliteConnection,
    id: &str,
) -> Result<Collection, AppError> {
    let row: Option<CollectionRow> = sqlx::query_as(concat!(
        "SELECT id, name, description, sort_order, created_at, updated_at ",
        "FROM collections WHERE id = ?"
    ))
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?;
    row.map(collection_from_row)
        .ok_or_else(collection_not_found)
}

async fn folder_in(conn: &mut SqliteConnection, id: &str) -> Result<Folder, AppError> {
    let row: Option<FolderRow> = sqlx::query_as(concat!(
        "SELECT id, collection_id, parent_folder_id, name, description, sort_order, created_at, \
         updated_at ",
        "FROM folders WHERE id = ?"
    ))
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?;
    row.map(folder_from_row).ok_or_else(folder_not_found)
}

async fn request_in(conn: &mut SqliteConnection, id: &str) -> Result<SavedRequest, AppError> {
    let row: Option<RequestRow> = sqlx::query_as(concat!(
        "SELECT id, collection_id, folder_id, name, method, url, params_json, headers_json, ",
        "body_json, auth_json, sort_order, created_at, updated_at, description FROM requests ",
        "WHERE id = ?"
    ))
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?;
    request_from_row(row.ok_or_else(request_not_found)?)
}

async fn collection_exists(conn: &mut SqliteConnection, id: &str) -> Result<bool, AppError> {
    let found: Option<i64> = sqlx::query_scalar("SELECT 1 FROM collections WHERE id = ?")
        .bind(id)
        .fetch_optional(&mut *conn)
        .await?;
    Ok(found.is_some())
}

/// Whether folder `folder_id` exists inside `collection_id`.
async fn folder_in_collection(
    conn: &mut SqliteConnection,
    folder_id: &str,
    collection_id: &str,
) -> Result<bool, AppError> {
    let found: Option<i64> =
        sqlx::query_scalar("SELECT 1 FROM folders WHERE id = ? AND collection_id = ?")
            .bind(folder_id)
            .bind(collection_id)
            .fetch_optional(&mut *conn)
            .await?;
    Ok(found.is_some())
}

// ---------------------------------------------------------------------------
// Tree
// ---------------------------------------------------------------------------

/// Every collection with its full tree, by `sort_order`.
pub async fn list(pool: &SqlitePool) -> Result<Vec<CollectionTree>, AppError> {
    let mut conn = pool.acquire().await?;
    trees_in(&mut conn, None).await
}

/// The trees of all collections, or of the one collection `only`.
pub(super) async fn trees_in(
    conn: &mut SqliteConnection,
    only: Option<&str>,
) -> Result<Vec<CollectionTree>, AppError> {
    let collections: Vec<CollectionRow> = sqlx::query_as(concat!(
        "SELECT id, name, description, sort_order, created_at, updated_at FROM collections ",
        "WHERE ?1 IS NULL OR id = ?1 ORDER BY sort_order, id"
    ))
    .bind(only)
    .fetch_all(&mut *conn)
    .await?;
    let folders: Vec<FolderRow> = sqlx::query_as(concat!(
        "SELECT id, collection_id, parent_folder_id, name, description, sort_order, created_at, \
         updated_at ",
        "FROM folders WHERE ?1 IS NULL OR collection_id = ?1 ORDER BY sort_order, id"
    ))
    .bind(only)
    .fetch_all(&mut *conn)
    .await?;
    let requests: Vec<SummaryRow> = sqlx::query_as(concat!(
        "SELECT id, collection_id, folder_id, name, method, sort_order FROM requests ",
        "WHERE ?1 IS NULL OR collection_id = ?1 ORDER BY sort_order, id"
    ))
    .bind(only)
    .fetch_all(&mut *conn)
    .await?;

    let mut parts = TreeParts::default();
    for row in folders {
        let folder = folder_from_row(row);
        match &folder.parent_folder_id {
            Some(parent) => parts.folders_by_parent.entry(parent.clone()),
            None => parts.root_folders.entry(folder.collection_id.clone()),
        }
        .or_default()
        .push(folder);
    }
    for (id, collection_id, folder_id, name, method, sort_order) in requests {
        let summary = RequestSummary {
            id,
            name,
            method: parse_method(method)?,
            sort_order,
        };
        match folder_id {
            Some(folder) => parts.requests_by_folder.entry(folder),
            None => parts.root_requests.entry(collection_id),
        }
        .or_default()
        .push(summary);
    }

    Ok(collections
        .into_iter()
        .map(|row| {
            let mut tree = CollectionTree::new(collection_from_row(row));
            tree.folders = parts
                .root_folders
                .remove(&tree.id)
                .unwrap_or_default()
                .into_iter()
                .map(|folder| parts.node(folder))
                .collect();
            tree.requests = parts.root_requests.remove(&tree.id).unwrap_or_default();
            tree
        })
        .collect())
}

/// Rows grouped by parent, consumed while the tree is built (so a corrupt
/// cycle can never loop).
#[derive(Default)]
struct TreeParts {
    root_folders: HashMap<String, Vec<Folder>>,
    folders_by_parent: HashMap<String, Vec<Folder>>,
    root_requests: HashMap<String, Vec<RequestSummary>>,
    requests_by_folder: HashMap<String, Vec<RequestSummary>>,
}

impl TreeParts {
    fn node(&mut self, folder: Folder) -> FolderNode {
        let mut node = FolderNode::new(folder);
        node.requests = self.requests_by_folder.remove(&node.id).unwrap_or_default();
        node.folders = self
            .folders_by_parent
            .remove(&node.id)
            .unwrap_or_default()
            .into_iter()
            .map(|child| self.node(child))
            .collect();
        node
    }
}

fn find_node(folders: Vec<FolderNode>, id: &str) -> Option<FolderNode> {
    for folder in folders {
        if folder.id == id {
            return Some(folder);
        }
        if let Some(found) = find_node(folder.folders, id) {
            return Some(found);
        }
    }
    None
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

/// Creates a collection, placed last.
pub async fn create_collection(
    pool: &SqlitePool,
    name: &str,
    description: Option<&str>,
) -> Result<Collection, AppError> {
    let name = normalize_name(name)?;
    let description = checked_description(description, "description")?;
    let id = new_id();
    let mut conn = pool.acquire().await?;
    sqlx::query(concat!(
        "INSERT INTO collections (id, name, description, sort_order, created_at, updated_at) ",
        "VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort_order) + 1, 0) FROM collections), ",
        now_sql!(),
        ", ",
        now_sql!(),
        ")"
    ))
    .bind(&id)
    .bind(name)
    .bind(description)
    .execute(&mut *conn)
    .await?;
    collection_in(&mut conn, &id).await
}

/// Renames a collection and replaces its description (missing → `NULL`).
pub async fn update_collection(
    pool: &SqlitePool,
    id: &str,
    name: &str,
    description: Option<&str>,
) -> Result<Collection, AppError> {
    let name = normalize_name(name)?;
    let description = checked_description(description, "description")?;
    let mut conn = pool.acquire().await?;
    let updated = sqlx::query(concat!(
        "UPDATE collections SET name = ?, description = ?, updated_at = ",
        now_sql!(),
        " WHERE id = ?"
    ))
    .bind(name)
    .bind(description)
    .bind(id)
    .execute(&mut *conn)
    .await?;
    if updated.rows_affected() == 0 {
        return Err(collection_not_found());
    }
    collection_in(&mut conn, id).await
}

/// Deletes a collection with everything in it (FK cascade).
pub async fn delete_collection(pool: &SqlitePool, id: &str) -> Result<(), AppError> {
    let deleted = sqlx::query("DELETE FROM collections WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(collection_not_found());
    }
    Ok(())
}

/// Deep-copies a collection, placed right after the original, in one
/// transaction.
pub async fn duplicate_collection(pool: &SqlitePool, id: &str) -> Result<CollectionTree, AppError> {
    let mut tx = pool.begin().await?;
    let original = collection_in(&mut tx, id).await?;
    sqlx::query("UPDATE collections SET sort_order = sort_order + 1 WHERE sort_order > ?")
        .bind(original.sort_order)
        .execute(&mut *tx)
        .await?;
    let copy_id = new_id();
    sqlx::query(concat!(
        "INSERT INTO collections (id, name, description, sort_order, created_at, updated_at) ",
        "SELECT ?, name || ?, description, sort_order + 1, ",
        now_sql!(),
        ", ",
        now_sql!(),
        " FROM collections WHERE id = ?"
    ))
    .bind(&copy_id)
    .bind(COPY_SUFFIX)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    copy_children(&mut tx, id, None, &copy_id, None).await?;
    let tree = trees_in(&mut tx, Some(&copy_id)).await?.pop();
    tx.commit().await?;
    tree.ok_or_else(collection_not_found)
}

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------

/// Creates a folder in `collection_id` (under `parent_folder_id` if given),
/// placed last among its sibling folders.
pub async fn create_folder(
    pool: &SqlitePool,
    collection_id: &str,
    parent_folder_id: Option<&str>,
    name: &str,
) -> Result<Folder, AppError> {
    let name = normalize_name(name)?;
    let mut tx = pool.begin().await?;
    if !collection_exists(&mut tx, collection_id).await? {
        return Err(collection_not_found());
    }
    if let Some(parent) = parent_folder_id
        && !folder_in_collection(&mut tx, parent, collection_id).await?
    {
        return Err(AppError::validation(
            "parentFolderId",
            "The parent folder is not in this collection.",
        ));
    }
    let id = new_id();
    sqlx::query(concat!(
        "INSERT INTO folders (id, collection_id, parent_folder_id, name, sort_order, ",
        "created_at, updated_at) VALUES (?1, ?2, ?3, ?4, (SELECT COALESCE(MAX(sort_order) + 1, 0) ",
        "FROM folders WHERE collection_id = ?2 AND parent_folder_id IS ?3), ",
        now_sql!(),
        ", ",
        now_sql!(),
        ")"
    ))
    .bind(&id)
    .bind(collection_id)
    .bind(parent_folder_id)
    .bind(name)
    .execute(&mut *tx)
    .await?;
    let folder = folder_in(&mut tx, &id).await?;
    tx.commit().await?;
    Ok(folder)
}

/// Replaces a folder's description (`None` or blank clears it).
pub async fn set_folder_description(
    pool: &SqlitePool,
    id: &str,
    description: Option<&str>,
) -> Result<Folder, AppError> {
    let description = checked_description(description, "description")?;
    let mut conn = pool.acquire().await?;
    let updated = sqlx::query(concat!(
        "UPDATE folders SET description = ?, updated_at = ",
        now_sql!(),
        " WHERE id = ?"
    ))
    .bind(description)
    .bind(id)
    .execute(&mut *conn)
    .await?;
    if updated.rows_affected() == 0 {
        return Err(folder_not_found());
    }
    folder_in(&mut conn, id).await
}

/// Renames a folder.
pub async fn update_folder(pool: &SqlitePool, id: &str, name: &str) -> Result<Folder, AppError> {
    let name = normalize_name(name)?;
    let mut conn = pool.acquire().await?;
    let updated = sqlx::query(concat!(
        "UPDATE folders SET name = ?, updated_at = ",
        now_sql!(),
        " WHERE id = ?"
    ))
    .bind(name)
    .bind(id)
    .execute(&mut *conn)
    .await?;
    if updated.rows_affected() == 0 {
        return Err(folder_not_found());
    }
    folder_in(&mut conn, id).await
}

/// Deletes a folder with everything in it (FK cascade).
pub async fn delete_folder(pool: &SqlitePool, id: &str) -> Result<(), AppError> {
    let deleted = sqlx::query("DELETE FROM folders WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(folder_not_found());
    }
    Ok(())
}

/// Deep-copies a folder, placed right after the original, in one
/// transaction.
pub async fn duplicate_folder(pool: &SqlitePool, id: &str) -> Result<FolderNode, AppError> {
    let mut tx = pool.begin().await?;
    let original = folder_in(&mut tx, id).await?;
    sqlx::query(concat!(
        "UPDATE folders SET sort_order = sort_order + 1 ",
        "WHERE collection_id = ? AND parent_folder_id IS ? AND sort_order > ?"
    ))
    .bind(&original.collection_id)
    .bind(&original.parent_folder_id)
    .bind(original.sort_order)
    .execute(&mut *tx)
    .await?;
    let copy_id = new_id();
    copy_folder_row(
        &mut tx,
        id,
        &copy_id,
        &original.collection_id,
        original.parent_folder_id.as_deref(),
        COPY_SUFFIX,
        Some(original.sort_order + 1),
    )
    .await?;
    copy_children(
        &mut tx,
        &original.collection_id,
        Some(id),
        &original.collection_id,
        Some(&copy_id),
    )
    .await?;
    let trees = trees_in(&mut tx, Some(&original.collection_id)).await?;
    tx.commit().await?;
    let folders = trees.into_iter().flat_map(|tree| tree.folders).collect();
    find_node(folders, &copy_id).ok_or_else(folder_not_found)
}

/// Copies one folder row (not its contents). `sort_order = None` keeps the
/// original position.
async fn copy_folder_row(
    conn: &mut SqliteConnection,
    source_id: &str,
    copy_id: &str,
    collection_id: &str,
    parent_folder_id: Option<&str>,
    suffix: &str,
    sort_order: Option<i64>,
) -> Result<(), AppError> {
    sqlx::query(concat!(
        "INSERT INTO folders (id, collection_id, parent_folder_id, name, description, ",
        "sort_order, created_at, updated_at) SELECT ?, ?, ?, name || ?, description, ",
        "COALESCE(?, sort_order), ",
        now_sql!(),
        ", ",
        now_sql!(),
        " FROM folders WHERE id = ?"
    ))
    .bind(copy_id)
    .bind(collection_id)
    .bind(parent_folder_id)
    .bind(suffix)
    .bind(sort_order)
    .bind(source_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Copies one request row. `sort_order = None` keeps the original position.
async fn copy_request_row(
    conn: &mut SqliteConnection,
    source_id: &str,
    copy_id: &str,
    collection_id: &str,
    folder_id: Option<&str>,
    suffix: &str,
    sort_order: Option<i64>,
) -> Result<(), AppError> {
    sqlx::query(concat!(
        "INSERT INTO requests (id, collection_id, folder_id, name, method, url, params_json, ",
        "headers_json, body_json, auth_json, description, sort_order, created_at, ",
        "updated_at) SELECT ?, ?, ?, name || ?, method, url, params_json, headers_json, ",
        "body_json, auth_json, description, COALESCE(?, sort_order), ",
        now_sql!(),
        ", ",
        now_sql!(),
        " FROM requests WHERE id = ?"
    ))
    .bind(copy_id)
    .bind(collection_id)
    .bind(folder_id)
    .bind(suffix)
    .bind(sort_order)
    .bind(source_id)
    .execute(&mut *conn)
    .await?;
    crate::db::examples::copy_all(conn, source_id, copy_id).await?;
    Ok(())
}

/// Copies everything inside (`source_collection`, `source_folder`) into
/// (`target_collection`, `target_folder`), keeping names and order. Works
/// through a stack instead of recursion.
async fn copy_children(
    conn: &mut SqliteConnection,
    source_collection: &str,
    source_folder: Option<&str>,
    target_collection: &str,
    target_folder: Option<&str>,
) -> Result<(), AppError> {
    let mut pending: Vec<(Option<String>, Option<String>)> = vec![(
        source_folder.map(str::to_owned),
        target_folder.map(str::to_owned),
    )];
    while let Some((source, target)) = pending.pop() {
        let requests: Vec<String> = sqlx::query_scalar(
            "SELECT id FROM requests WHERE collection_id = ? AND folder_id IS ? ORDER BY sort_order, id",
        )
        .bind(source_collection)
        .bind(&source)
        .fetch_all(&mut *conn)
        .await?;
        for request_id in requests {
            copy_request_row(
                conn,
                &request_id,
                &new_id(),
                target_collection,
                target.as_deref(),
                "",
                None,
            )
            .await?;
        }
        let folders: Vec<String> = sqlx::query_scalar(concat!(
            "SELECT id FROM folders WHERE collection_id = ? AND parent_folder_id IS ? ",
            "ORDER BY sort_order, id"
        ))
        .bind(source_collection)
        .bind(&source)
        .fetch_all(&mut *conn)
        .await?;
        for folder_id in folders {
            let copy_id = new_id();
            copy_folder_row(
                conn,
                &folder_id,
                &copy_id,
                target_collection,
                target.as_deref(),
                "",
                None,
            )
            .await?;
            pending.push((Some(folder_id), Some(copy_id)));
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/// One saved request with its full draft.
pub async fn get_request(pool: &SqlitePool, id: &str) -> Result<SavedRequest, AppError> {
    let mut conn = pool.acquire().await?;
    request_in(&mut conn, id).await
}

/// Creates (`id = None`, placed last) or updates a saved request. An update
/// never moves the request: its location must match the input.
pub async fn save_request(
    pool: &SqlitePool,
    input: &SaveRequestInput,
) -> Result<SavedRequest, AppError> {
    let name = normalize_name(&input.name)?;
    let draft = &input.draft;
    let params = encode(&draft.params)?;
    let headers = encode(&draft.headers)?;
    let body = encode(&draft.body)?;
    let auth = encode(&draft.auth)?;
    let description = checked_description(draft.description.as_deref(), "draft.description")?;
    let collection_id = input.collection_id.as_str();
    let folder_id = input.folder_id.as_deref();

    let mut tx = pool.begin().await?;
    let id = match &input.id {
        Some(id) => {
            let location: Option<(String, Option<String>)> =
                sqlx::query_as("SELECT collection_id, folder_id FROM requests WHERE id = ?")
                    .bind(id)
                    .fetch_optional(&mut *tx)
                    .await?;
            let (current_collection, current_folder) = location.ok_or_else(request_not_found)?;
            if current_collection != collection_id {
                return Err(AppError::validation(
                    "collectionId",
                    "Saving does not move a request.",
                ));
            }
            if current_folder.as_deref() != folder_id {
                return Err(AppError::validation(
                    "folderId",
                    "Saving does not move a request.",
                ));
            }
            sqlx::query(concat!(
                "UPDATE requests SET name = ?, method = ?, url = ?, params_json = ?, ",
                "headers_json = ?, body_json = ?, auth_json = ?, description = ?, updated_at = ",
                now_sql!(),
                " WHERE id = ?"
            ))
            .bind(name)
            .bind(draft.method.as_str())
            .bind(&draft.url)
            .bind(params)
            .bind(headers)
            .bind(body)
            .bind(auth)
            .bind(&description)
            .bind(id)
            .execute(&mut *tx)
            .await?;
            id.clone()
        }
        None => {
            if !collection_exists(&mut tx, collection_id).await? {
                return Err(collection_not_found());
            }
            if let Some(folder) = folder_id
                && !folder_in_collection(&mut tx, folder, collection_id).await?
            {
                return Err(AppError::validation(
                    "folderId",
                    "The folder is not in this collection.",
                ));
            }
            let id = new_id();
            sqlx::query(concat!(
                "INSERT INTO requests (id, collection_id, folder_id, name, method, url, ",
                "params_json, headers_json, body_json, auth_json, description, sort_order, ",
                "created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ",
                "(SELECT COALESCE(MAX(sort_order) + 1, 0) FROM requests ",
                "WHERE collection_id = ?2 AND folder_id IS ?3), ",
                now_sql!(),
                ", ",
                now_sql!(),
                ")"
            ))
            .bind(&id)
            .bind(collection_id)
            .bind(folder_id)
            .bind(name)
            .bind(draft.method.as_str())
            .bind(&draft.url)
            .bind(params)
            .bind(headers)
            .bind(body)
            .bind(auth)
            .bind(&description)
            .execute(&mut *tx)
            .await?;
            id
        }
    };
    let saved = request_in(&mut tx, &id).await?;
    tx.commit().await?;
    Ok(saved)
}

/// Deletes a saved request; history and tab rows keep existing with
/// `request_id = NULL` (FK `ON DELETE SET NULL`).
pub async fn delete_request(pool: &SqlitePool, id: &str) -> Result<(), AppError> {
    let deleted = sqlx::query("DELETE FROM requests WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(request_not_found());
    }
    Ok(())
}

/// Copies a request, placed right after the original.
pub async fn duplicate_request(pool: &SqlitePool, id: &str) -> Result<SavedRequest, AppError> {
    let mut tx = pool.begin().await?;
    let original = request_in(&mut tx, id).await?;
    sqlx::query(concat!(
        "UPDATE requests SET sort_order = sort_order + 1 ",
        "WHERE collection_id = ? AND folder_id IS ? AND sort_order > ?"
    ))
    .bind(&original.collection_id)
    .bind(&original.folder_id)
    .bind(original.sort_order)
    .execute(&mut *tx)
    .await?;
    let copy_id = new_id();
    copy_request_row(
        &mut tx,
        id,
        &copy_id,
        &original.collection_id,
        original.folder_id.as_deref(),
        COPY_SUFFIX,
        Some(original.sort_order + 1),
    )
    .await?;
    let copy = request_in(&mut tx, &copy_id).await?;
    tx.commit().await?;
    Ok(copy)
}

// ---------------------------------------------------------------------------
// Move
// ---------------------------------------------------------------------------

/// Ids of one sibling list of `kind`, in order.
async fn sibling_ids(
    conn: &mut SqliteConnection,
    kind: ItemKind,
    collection_id: &str,
    parent: Option<&str>,
) -> Result<Vec<String>, AppError> {
    let sql = match kind {
        ItemKind::Folder => concat!(
            "SELECT id FROM folders WHERE collection_id = ? AND parent_folder_id IS ? ",
            "ORDER BY sort_order, id"
        ),
        ItemKind::Request => concat!(
            "SELECT id FROM requests WHERE collection_id = ? AND folder_id IS ? ",
            "ORDER BY sort_order, id"
        ),
    };
    Ok(sqlx::query_scalar(sql)
        .bind(collection_id)
        .bind(parent)
        .fetch_all(&mut *conn)
        .await?)
}

/// Sets `sort_order` to 0, 1, 2, … in list order.
async fn renumber(
    conn: &mut SqliteConnection,
    kind: ItemKind,
    ids: &[String],
) -> Result<(), AppError> {
    let sql = match kind {
        ItemKind::Folder => "UPDATE folders SET sort_order = ? WHERE id = ?",
        ItemKind::Request => "UPDATE requests SET sort_order = ? WHERE id = ?",
    };
    for (index, id) in ids.iter().enumerate() {
        let order = i64::try_from(index).unwrap_or(i64::MAX);
        sqlx::query(sql)
            .bind(order)
            .bind(id)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

/// Moves a folder or request to (`target_collection_id`, `target_folder_id`)
/// at `index` of its kind's list, in one transaction.
pub async fn move_item(pool: &SqlitePool, input: &MoveItemInput) -> Result<(), AppError> {
    let target_collection = input.target_collection_id.as_str();
    let target_folder = input.target_folder_id.as_deref();
    let mut tx = pool.begin().await?;

    if !collection_exists(&mut tx, target_collection).await? {
        return Err(collection_not_found());
    }
    if let Some(folder) = target_folder
        && !folder_in_collection(&mut tx, folder, target_collection).await?
    {
        return Err(AppError::validation(
            "targetFolderId",
            "The target folder is not in this collection.",
        ));
    }

    let (source_collection, source_parent) = match input.kind {
        ItemKind::Request => {
            let location: Option<(String, Option<String>)> =
                sqlx::query_as("SELECT collection_id, folder_id FROM requests WHERE id = ?")
                    .bind(&input.id)
                    .fetch_optional(&mut *tx)
                    .await?;
            location.ok_or_else(request_not_found)?
        }
        ItemKind::Folder => {
            let folder = folder_in(&mut tx, &input.id).await?;
            if let Some(target) = target_folder
                && is_self_or_descendant(&mut tx, target, &input.id).await?
            {
                return Err(AppError::validation(
                    "targetFolderId",
                    "A folder cannot be moved into itself.",
                ));
            }
            (folder.collection_id, folder.parent_folder_id)
        }
    };

    let same_list =
        source_collection == target_collection && source_parent.as_deref() == target_folder;
    let mut source_list = sibling_ids(
        &mut tx,
        input.kind,
        &source_collection,
        source_parent.as_deref(),
    )
    .await?;
    source_list.retain(|id| id != &input.id);
    let mut target_list = if same_list {
        std::mem::take(&mut source_list)
    } else {
        sibling_ids(&mut tx, input.kind, target_collection, target_folder).await?
    };
    let index = usize::try_from(input.index)
        .unwrap_or(usize::MAX)
        .min(target_list.len());
    target_list.insert(index, input.id.clone());

    match input.kind {
        ItemKind::Request => {
            sqlx::query(concat!(
                "UPDATE requests SET collection_id = ?, folder_id = ?, updated_at = ",
                now_sql!(),
                " WHERE id = ?"
            ))
            .bind(target_collection)
            .bind(target_folder)
            .bind(&input.id)
            .execute(&mut *tx)
            .await?;
        }
        ItemKind::Folder => {
            sqlx::query(concat!(
                "UPDATE folders SET collection_id = ?, parent_folder_id = ?, updated_at = ",
                now_sql!(),
                " WHERE id = ?"
            ))
            .bind(target_collection)
            .bind(target_folder)
            .bind(&input.id)
            .execute(&mut *tx)
            .await?;
            if source_collection != target_collection {
                move_subtree_collection(&mut tx, &input.id, target_collection).await?;
            }
        }
    }

    if !same_list {
        renumber(&mut tx, input.kind, &source_list).await?;
    }
    renumber(&mut tx, input.kind, &target_list).await?;
    tx.commit().await?;
    Ok(())
}

/// Whether `candidate` is `folder_id` or lies below it (walks up from
/// `candidate`; bounded so a corrupt cycle cannot loop forever).
async fn is_self_or_descendant(
    conn: &mut SqliteConnection,
    candidate: &str,
    folder_id: &str,
) -> Result<bool, AppError> {
    let mut current = Some(candidate.to_owned());
    let mut steps = 0_u32;
    while let Some(id) = current {
        if id == folder_id {
            return Ok(true);
        }
        steps += 1;
        if steps > 10_000 {
            return Err(AppError::new(
                ErrorCode::Database,
                "The folder tree could not be read.",
            ));
        }
        current = sqlx::query_scalar::<_, Option<String>>(
            "SELECT parent_folder_id FROM folders WHERE id = ?",
        )
        .bind(&id)
        .fetch_optional(&mut *conn)
        .await?
        .flatten();
    }
    Ok(false)
}

/// Sets `collection_id` of every folder below `folder_id` and of every
/// request in the subtree (the folder itself is already updated).
async fn move_subtree_collection(
    conn: &mut SqliteConnection,
    folder_id: &str,
    collection_id: &str,
) -> Result<(), AppError> {
    let mut pending = vec![folder_id.to_owned()];
    while let Some(parent) = pending.pop() {
        sqlx::query("UPDATE requests SET collection_id = ? WHERE folder_id = ?")
            .bind(collection_id)
            .bind(&parent)
            .execute(&mut *conn)
            .await?;
        let children: Vec<String> =
            sqlx::query_scalar("SELECT id FROM folders WHERE parent_folder_id = ?")
                .bind(&parent)
                .fetch_all(&mut *conn)
                .await?;
        for child in children {
            sqlx::query("UPDATE folders SET collection_id = ? WHERE id = ?")
                .bind(collection_id)
                .bind(&child)
                .execute(&mut *conn)
                .await?;
            pending.push(child);
        }
    }
    Ok(())
}

#[cfg(test)]
#[path = "collections_tests.rs"]
mod tests;
