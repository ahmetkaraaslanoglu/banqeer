//! `request_examples` queries (ADR-0020, `database-schema.md#request_examples`).
//!
//! Example bodies can contain personal data or tokens: nothing here logs
//! them, and error messages never include them.

use std::collections::HashMap;

use sqlx::{SqliteConnection, SqlitePool};

use crate::codecs::collection::FileExample;

use crate::db::collections::new_id;
use crate::db::now_sql;
use crate::error::{AppError, ErrorCode};
use crate::models::collection::normalize_name;
use crate::models::example::{ExampleInput, MAX_EXAMPLE_BODY_BYTES, RequestExample};
use crate::models::http::ResponseHeader;

type ExampleRow = (
    String,
    String,
    String,
    i64,
    Option<String>,
    String,
    Option<String>,
    String,
    i64,
    String,
    String,
);

/// The selected columns, in `ExampleRow` order (a macro so queries stay
/// static strings).
macro_rules! columns {
    () => {
        "id, request_id, name, status_code, status_text, headers_json, content_type, body, \
         sort_order, created_at, updated_at"
    };
}

fn example_not_found() -> AppError {
    AppError::new(ErrorCode::NotFound, "The example was not found.")
}

fn request_not_found() -> AppError {
    AppError::new(ErrorCode::NotFound, "The request was not found.")
}

fn from_row(row: ExampleRow) -> Result<RequestExample, AppError> {
    let (
        id,
        request_id,
        name,
        status_code,
        status_text,
        headers,
        content_type,
        body,
        sort_order,
        created_at,
        updated_at,
    ) = row;
    let headers: Vec<ResponseHeader> = serde_json::from_str(&headers)
        .map_err(|_| AppError::new(ErrorCode::Database, "A saved example could not be read."))?;
    Ok(RequestExample {
        id,
        request_id,
        name,
        status_code: u16::try_from(status_code).unwrap_or(0),
        status_text,
        headers,
        content_type,
        body,
        sort_order,
        created_at,
        updated_at,
    })
}

async fn example_in(conn: &mut SqliteConnection, id: &str) -> Result<RequestExample, AppError> {
    let row: Option<ExampleRow> = sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM request_examples WHERE id = ?"
    ))
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?;
    from_row(row.ok_or_else(example_not_found)?)
}

/// The examples of `request_id`, in order. An unknown request has none.
pub async fn list(pool: &SqlitePool, request_id: &str) -> Result<Vec<RequestExample>, AppError> {
    let rows: Vec<ExampleRow> = sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM request_examples WHERE request_id = ? ORDER BY sort_order, id"
    ))
    .bind(request_id)
    .fetch_all(pool)
    .await?;
    rows.into_iter().map(from_row).collect()
}

/// Stores a response as the last example of its request.
pub async fn create(pool: &SqlitePool, input: &ExampleInput) -> Result<RequestExample, AppError> {
    let name = normalize_name(&input.name)?;
    if input.body.len() > MAX_EXAMPLE_BODY_BYTES {
        return Err(AppError::validation(
            "body",
            "The response is too large to keep as an example (1 MB at most).",
        ));
    }
    let headers = serde_json::to_string(&input.headers)
        .map_err(|_| AppError::internal("Could not encode the example."))?;
    let mut tx = pool.begin().await?;
    let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM requests WHERE id = ?")
        .bind(&input.request_id)
        .fetch_optional(&mut *tx)
        .await?;
    if exists.is_none() {
        return Err(request_not_found());
    }
    let id = new_id();
    sqlx::query(concat!(
        "INSERT INTO request_examples (id, request_id, name, status_code, status_text, ",
        "headers_json, content_type, body, sort_order, created_at, updated_at) ",
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ",
        "(SELECT COALESCE(MAX(sort_order) + 1, 0) FROM request_examples WHERE request_id = ?2), ",
        now_sql!(),
        ", ",
        now_sql!(),
        ")"
    ))
    .bind(&id)
    .bind(&input.request_id)
    .bind(name)
    .bind(i64::from(input.status_code))
    .bind(&input.status_text)
    .bind(headers)
    .bind(&input.content_type)
    .bind(&input.body)
    .execute(&mut *tx)
    .await?;
    let example = example_in(&mut tx, &id).await?;
    tx.commit().await?;
    Ok(example)
}

/// Renames an example.
pub async fn rename(pool: &SqlitePool, id: &str, name: &str) -> Result<RequestExample, AppError> {
    let name = normalize_name(name)?;
    let mut conn = pool.acquire().await?;
    let updated = sqlx::query(concat!(
        "UPDATE request_examples SET name = ?, updated_at = ",
        now_sql!(),
        " WHERE id = ?"
    ))
    .bind(name)
    .bind(id)
    .execute(&mut *conn)
    .await?;
    if updated.rows_affected() == 0 {
        return Err(example_not_found());
    }
    example_in(&mut conn, id).await
}

/// Deletes an example.
pub async fn delete(pool: &SqlitePool, id: &str) -> Result<(), AppError> {
    let deleted = sqlx::query("DELETE FROM request_examples WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(example_not_found());
    }
    Ok(())
}

/// The examples of every request in `collection_id`, by request id, in
/// order (for collection export).
pub(super) async fn for_collection(
    conn: &mut SqliteConnection,
    collection_id: &str,
) -> Result<HashMap<String, Vec<FileExample>>, AppError> {
    let rows: Vec<ExampleRow> = sqlx::query_as(concat!(
        "SELECT e.id, e.request_id, e.name, e.status_code, e.status_text, e.headers_json, ",
        "e.content_type, e.body, e.sort_order, e.created_at, e.updated_at ",
        "FROM request_examples e JOIN requests r ON r.id = e.request_id ",
        "WHERE r.collection_id = ? ORDER BY e.sort_order, e.id"
    ))
    .bind(collection_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut by_request: HashMap<String, Vec<FileExample>> = HashMap::new();
    for row in rows {
        let example = from_row(row)?;
        by_request
            .entry(example.request_id)
            .or_default()
            .push(FileExample {
                name: example.name,
                status_code: example.status_code,
                status_text: example.status_text,
                headers: example.headers,
                content_type: example.content_type,
                body: example.body,
            });
    }
    Ok(by_request)
}

/// Inserts imported examples for `request_id`, in order.
pub(super) async fn insert_file_examples(
    conn: &mut SqliteConnection,
    request_id: &str,
    examples: &[FileExample],
) -> Result<(), AppError> {
    for (index, example) in examples.iter().enumerate() {
        if example.body.len() > MAX_EXAMPLE_BODY_BYTES {
            return Err(AppError::new(
                ErrorCode::Parse,
                "An example in the file is too large (1 MB at most).",
            ));
        }
        let headers = serde_json::to_string(&example.headers)
            .map_err(|_| AppError::internal("Could not encode the example."))?;
        sqlx::query(concat!(
            "INSERT INTO request_examples (id, request_id, name, status_code, status_text, ",
            "headers_json, content_type, body, sort_order, created_at, updated_at) ",
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ",
            now_sql!(),
            ", ",
            now_sql!(),
            ")"
        ))
        .bind(new_id())
        .bind(request_id)
        .bind(normalize_name(&example.name).unwrap_or_else(|_| "Example".to_owned()))
        .bind(i64::from(example.status_code))
        .bind(&example.status_text)
        .bind(headers)
        .bind(&example.content_type)
        .bind(&example.body)
        .bind(i64::try_from(index).unwrap_or(i64::MAX))
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

/// Copies the examples of `source_request` to `copy_request` (used when a
/// request, folder, or collection is duplicated).
pub(super) async fn copy_all(
    conn: &mut SqliteConnection,
    source_request: &str,
    copy_request: &str,
) -> Result<(), AppError> {
    let ids: Vec<String> = sqlx::query_scalar(
        "SELECT id FROM request_examples WHERE request_id = ? ORDER BY sort_order",
    )
    .bind(source_request)
    .fetch_all(&mut *conn)
    .await?;
    for id in ids {
        sqlx::query(concat!(
            "INSERT INTO request_examples (id, request_id, name, status_code, status_text, ",
            "headers_json, content_type, body, sort_order, created_at, updated_at) ",
            "SELECT ?, ?, name, status_code, status_text, headers_json, content_type, body, ",
            "sort_order, ",
            now_sql!(),
            ", ",
            now_sql!(),
            " FROM request_examples WHERE id = ?"
        ))
        .bind(new_id())
        .bind(copy_request)
        .bind(&id)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

#[cfg(test)]
#[path = "examples_tests.rs"]
mod tests;
