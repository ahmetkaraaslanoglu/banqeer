//! Reading a collection for export and inserting an imported one
//! (ADR-0010, `ipc-contracts.md#import-and-export`).
//!
//! Saved drafts can contain secrets (ADR-0008): nothing here logs names,
//! URLs, or drafts.

use std::collections::HashMap;

use sqlx::{SqliteConnection, SqlitePool};

use crate::codecs::collection::{FileCollection, FileExample, FileFolder, FileRequest};
use crate::db::collections::{
    FolderRow, RequestRow, collection_in, collection_not_found, encode, folder_from_row, new_id,
    request_from_row, trees_in,
};
use crate::db::now_sql;
use crate::error::AppError;
use crate::models::collection::{
    CollectionTree, Folder, SavedRequest, checked_description, normalize_description,
    normalize_name,
};

/// Collection `id` with every folder and saved request draft, in
/// `sort_order`, read in one transaction so the file is a consistent
/// snapshot. Unknown id → `not_found`.
pub async fn export_collection(pool: &SqlitePool, id: &str) -> Result<FileCollection, AppError> {
    let mut tx = pool.begin().await?;
    let collection = collection_in(&mut tx, id).await?;
    let folders: Vec<FolderRow> = sqlx::query_as(concat!(
        "SELECT id, collection_id, parent_folder_id, name, description, sort_order, created_at, ",
        "updated_at ",
        "FROM folders WHERE collection_id = ? ORDER BY sort_order, id"
    ))
    .bind(id)
    .fetch_all(&mut *tx)
    .await?;
    let requests: Vec<RequestRow> = sqlx::query_as(concat!(
        "SELECT id, collection_id, folder_id, name, method, url, params_json, headers_json, ",
        "body_json, auth_json, sort_order, created_at, updated_at, description FROM requests ",
        "WHERE collection_id = ? ORDER BY sort_order, id"
    ))
    .bind(id)
    .fetch_all(&mut *tx)
    .await?;
    let examples = crate::db::examples::for_collection(&mut tx, id).await?;
    tx.commit().await?;

    let mut parts = ExportParts {
        examples,
        ..ExportParts::default()
    };
    for row in folders {
        let folder = folder_from_row(row);
        parts
            .folders
            .entry(folder.parent_folder_id.clone())
            .or_default()
            .push(folder);
    }
    for row in requests {
        let request = request_from_row(row)?;
        parts
            .requests
            .entry(request.folder_id.clone())
            .or_default()
            .push(request);
    }
    Ok(FileCollection {
        name: collection.name,
        description: collection.description,
        folders: parts.folders_in(None),
        requests: parts.requests_in(None),
    })
}

/// Rows grouped by parent, consumed while the tree is built (so a corrupt
/// cycle can never loop).
#[derive(Default)]
struct ExportParts {
    folders: HashMap<Option<String>, Vec<Folder>>,
    requests: HashMap<Option<String>, Vec<SavedRequest>>,
    examples: HashMap<String, Vec<FileExample>>,
}

impl ExportParts {
    fn folders_in(&mut self, parent: Option<String>) -> Vec<FileFolder> {
        self.folders
            .remove(&parent)
            .unwrap_or_default()
            .into_iter()
            .map(|folder| FileFolder {
                name: folder.name,
                description: folder.description,
                requests: self.requests_in(Some(folder.id.clone())),
                folders: self.folders_in(Some(folder.id)),
            })
            .collect()
    }

    fn requests_in(&mut self, folder: Option<String>) -> Vec<FileRequest> {
        self.requests
            .remove(&folder)
            .unwrap_or_default()
            .into_iter()
            .map(|request| FileRequest {
                examples: self.examples.remove(&request.id).unwrap_or_default(),
                name: request.name,
                request: request.draft,
            })
            .collect()
    }
}

/// Inserts `collection` as a new collection, placed last, with new ids and
/// array order as `sort_order`, in one transaction (a failure writes
/// nothing). Returns the new tree.
pub async fn import_collection(
    pool: &SqlitePool,
    collection: &FileCollection,
) -> Result<CollectionTree, AppError> {
    let name = normalize_name(&collection.name)?;
    let description = normalize_description(collection.description.as_deref());
    let collection_id = new_id();
    let mut tx = pool.begin().await?;
    sqlx::query(concat!(
        "INSERT INTO collections (id, name, description, sort_order, created_at, updated_at) ",
        "VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort_order) + 1, 0) FROM collections), ",
        now_sql!(),
        ", ",
        now_sql!(),
        ")"
    ))
    .bind(&collection_id)
    .bind(name)
    .bind(description)
    .execute(&mut *tx)
    .await?;

    // A stack instead of recursion.
    let mut pending: Vec<(Option<String>, &[FileFolder], &[FileRequest])> =
        vec![(None, &collection.folders, &collection.requests)];
    while let Some((folder_id, folders, requests)) = pending.pop() {
        for (index, request) in requests.iter().enumerate() {
            insert_request(
                &mut tx,
                &collection_id,
                folder_id.as_deref(),
                index,
                request,
            )
            .await?;
        }
        for (index, folder) in folders.iter().enumerate() {
            let id = new_id();
            sqlx::query(concat!(
                "INSERT INTO folders (id, collection_id, parent_folder_id, name, description, ",
                "sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ",
                now_sql!(),
                ", ",
                now_sql!(),
                ")"
            ))
            .bind(&id)
            .bind(&collection_id)
            .bind(folder_id.as_deref())
            .bind(normalize_name(&folder.name)?)
            .bind(checked_description(
                folder.description.as_deref(),
                "description",
            )?)
            .bind(sort_order(index))
            .execute(&mut *tx)
            .await?;
            pending.push((Some(id), &folder.folders, &folder.requests));
        }
    }

    let tree = trees_in(&mut tx, Some(&collection_id)).await?.pop();
    tx.commit().await?;
    tree.ok_or_else(collection_not_found)
}

fn sort_order(index: usize) -> i64 {
    i64::try_from(index).unwrap_or(i64::MAX)
}

async fn insert_request(
    conn: &mut SqliteConnection,
    collection_id: &str,
    folder_id: Option<&str>,
    index: usize,
    request: &FileRequest,
) -> Result<(), AppError> {
    let draft = &request.request;
    let id = new_id();
    sqlx::query(concat!(
        "INSERT INTO requests (id, collection_id, folder_id, name, method, url, params_json, ",
        "headers_json, body_json, auth_json, description, sort_order, created_at, updated_at) ",
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ",
        now_sql!(),
        ", ",
        now_sql!(),
        ")"
    ))
    .bind(&id)
    .bind(collection_id)
    .bind(folder_id)
    .bind(normalize_name(&request.name)?)
    .bind(draft.method.as_str())
    .bind(&draft.url)
    .bind(encode(&draft.params)?)
    .bind(encode(&draft.headers)?)
    .bind(encode(&draft.body)?)
    .bind(encode(&draft.auth)?)
    .bind(checked_description(
        draft.description.as_deref(),
        "description",
    )?)
    .bind(sort_order(index))
    .execute(&mut *conn)
    .await?;
    crate::db::examples::insert_file_examples(conn, &id, &request.examples).await?;
    Ok(())
}

#[cfg(test)]
#[path = "collection_files_tests.rs"]
mod tests;
