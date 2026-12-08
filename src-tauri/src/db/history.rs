//! `history_entries` queries (`system-overview.md` section 8).
//!
//! Only unresolved drafts are stored (ADR-0008). Nothing here logs URLs,
//! headers, bodies, or messages.

use sqlx::sqlite::SqliteRow;
use sqlx::{Row, SqlitePool};
use uuid::Uuid;

use crate::db::now_sql;
use crate::error::{AppError, ErrorCode};
use crate::models::history::{HistoryEntry, HistoryEntrySummary, HistoryOutcome, NewHistoryEntry};
use crate::models::http::{ResponseBody, ResponseHeader};
use crate::models::request::HttpMethod;

/// The newest entries kept; older ones are deleted on insert.
pub const MAX_ENTRIES: i64 = 500;
/// At most this many bytes of a text body are stored.
pub const MAX_BODY_BYTES: usize = 1024 * 1024;
/// Largest page `list` returns.
pub const MAX_PAGE: u32 = 200;

fn not_found() -> AppError {
    AppError::new(ErrorCode::NotFound, "The history entry was not found.")
}

fn unreadable() -> AppError {
    AppError::new(ErrorCode::Database, "A history entry could not be read.")
}

fn encode<T: serde::Serialize>(value: &T) -> Result<String, AppError> {
    serde_json::to_string(value)
        .map_err(|_| AppError::internal("Could not encode a history entry."))
}

/// `text` cut to at most `MAX_BODY_BYTES` at a character boundary, and
/// whether it was cut.
fn stored_body(text: &str) -> (&str, bool) {
    if text.len() <= MAX_BODY_BYTES {
        return (text, false);
    }
    let mut end = MAX_BODY_BYTES;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    (&text[..end], true)
}

fn to_i64(value: u64) -> i64 {
    i64::try_from(value).unwrap_or(i64::MAX)
}

/// Inserts an entry and prunes to the newest `MAX_ENTRIES` (the default
/// limit), in one transaction. Returns the new id.
pub async fn insert(pool: &SqlitePool, entry: &NewHistoryEntry<'_>) -> Result<String, AppError> {
    insert_with_limit(pool, entry, MAX_ENTRIES).await
}

/// Inserts an entry and prunes to the newest `limit` (at least 1), in one
/// transaction. Returns the new id.
pub async fn insert_with_limit(
    pool: &SqlitePool,
    entry: &NewHistoryEntry<'_>,
    limit: i64,
) -> Result<String, AppError> {
    let id = Uuid::now_v7().to_string();
    let snapshot = encode(entry.request)?;

    let mut status_code = None;
    let mut status_text = None;
    let mut size_bytes = None;
    let mut headers_json = None;
    let mut content_type = None;
    let mut body = None;
    let mut truncated = false;
    let mut error_code = None;
    let mut error_message = None;
    let duration_ms = match &entry.outcome {
        HistoryOutcome::Response {
            status,
            status_text: text,
            duration_ms,
            size_bytes: size,
            headers,
            content_type: kind,
            body: response_body,
        } => {
            status_code = Some(i64::from(*status));
            status_text = Some((*text).to_owned());
            size_bytes = Some(to_i64(*size));
            headers_json = Some(encode(headers)?);
            content_type = kind.map(str::to_owned);
            if let ResponseBody::Text {
                text,
                truncated: preview_truncated,
            } = response_body
            {
                let (stored, cut) = stored_body(text);
                body = Some(stored.to_owned());
                truncated = cut || *preview_truncated;
            }
            *duration_ms
        }
        HistoryOutcome::Failure { error, duration_ms } => {
            let code = serde_json::to_value(error.code)
                .ok()
                .and_then(|value| value.as_str().map(str::to_owned));
            error_code = code;
            error_message = Some(error.message.clone());
            *duration_ms
        }
    };

    let mut tx = pool.begin().await?;
    sqlx::query(concat!(
        "INSERT INTO history_entries (id, request_id, environment_id, request_snapshot_json, ",
        "method, url, status_code, status_text, duration_ms, response_size_bytes, ",
        "response_headers_json, response_content_type, response_body, response_body_truncated, ",
        "error_code, error_message, created_at) VALUES (?, ",
        "(SELECT id FROM requests WHERE id = ?), (SELECT id FROM environments WHERE id = ?), ",
        "?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ",
        now_sql!(),
        ")"
    ))
    .bind(&id)
    .bind(entry.request_id)
    .bind(entry.environment_id)
    .bind(snapshot)
    .bind(entry.request.method.as_str())
    .bind(&entry.request.url)
    .bind(status_code)
    .bind(status_text)
    .bind(to_i64(duration_ms))
    .bind(size_bytes)
    .bind(headers_json)
    .bind(content_type)
    .bind(body)
    .bind(truncated)
    .bind(error_code)
    .bind(error_message)
    .execute(&mut *tx)
    .await?;
    prune_in(&mut tx, limit.max(1)).await?;
    tx.commit().await?;
    Ok(id)
}

/// Keeps the newest `limit` entries (`limit` ≥ 1); used when the history
/// limit is lowered (ADR-0016).
pub async fn prune(pool: &SqlitePool, limit: i64) -> Result<(), AppError> {
    let mut conn = pool.acquire().await?;
    prune_in(&mut conn, limit.max(1)).await
}

async fn prune_in(conn: &mut sqlx::SqliteConnection, limit: i64) -> Result<(), AppError> {
    sqlx::query(
        "DELETE FROM history_entries WHERE id NOT IN \
         (SELECT id FROM history_entries ORDER BY id DESC LIMIT ?)",
    )
    .bind(limit)
    .execute(conn)
    .await?;
    Ok(())
}

fn method(row: &SqliteRow) -> Result<HttpMethod, AppError> {
    let text: String = row.try_get("method")?;
    serde_json::from_value(serde_json::Value::String(text)).map_err(|_| unreadable())
}

fn optional_u64(row: &SqliteRow, column: &str) -> Result<Option<u64>, AppError> {
    let value: Option<i64> = row.try_get(column)?;
    Ok(value.and_then(|value| u64::try_from(value).ok()))
}

fn summary(row: &SqliteRow) -> Result<HistoryEntrySummary, AppError> {
    let status_code: Option<i64> = row.try_get("status_code")?;
    Ok(HistoryEntrySummary {
        id: row.try_get("id")?,
        method: method(row)?,
        url: row.try_get("url")?,
        status_code: status_code.and_then(|code| u16::try_from(code).ok()),
        duration_ms: optional_u64(row, "duration_ms")?,
        error_code: row.try_get("error_code")?,
        created_at: row.try_get("created_at")?,
    })
}

/// Newest first; with `before`, only entries older than that id. `limit`
/// must be 1–200.
pub async fn list(
    pool: &SqlitePool,
    limit: u32,
    before: Option<&str>,
) -> Result<Vec<HistoryEntrySummary>, AppError> {
    if limit == 0 || limit > MAX_PAGE {
        return Err(AppError::validation(
            "limit",
            "The page size must be between 1 and 200.",
        ));
    }
    let rows = match before {
        Some(before) => {
            sqlx::query(concat!(
                "SELECT id, method, url, status_code, duration_ms, error_code, created_at ",
                "FROM history_entries WHERE id < ? ORDER BY id DESC LIMIT ?"
            ))
            .bind(before)
            .bind(i64::from(limit))
            .fetch_all(pool)
            .await?
        }
        None => {
            sqlx::query(concat!(
                "SELECT id, method, url, status_code, duration_ms, error_code, created_at ",
                "FROM history_entries ORDER BY id DESC LIMIT ?"
            ))
            .bind(i64::from(limit))
            .fetch_all(pool)
            .await?
        }
    };
    rows.iter().map(summary).collect()
}

/// One entry; `not_found` if missing, `database` if a stored JSON column
/// cannot be read.
pub async fn get(pool: &SqlitePool, id: &str) -> Result<HistoryEntry, AppError> {
    let row = sqlx::query("SELECT * FROM history_entries WHERE id = ?")
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or_else(not_found)?;

    let summary = summary(&row)?;
    let snapshot: String = row.try_get("request_snapshot_json")?;
    let request = serde_json::from_str(&snapshot).map_err(|_| unreadable())?;
    let headers_json: Option<String> = row.try_get("response_headers_json")?;
    let response_headers = headers_json
        .map(|json| serde_json::from_str::<Vec<ResponseHeader>>(&json))
        .transpose()
        .map_err(|_| unreadable())?;

    Ok(HistoryEntry {
        id: summary.id,
        method: summary.method,
        url: summary.url,
        status_code: summary.status_code,
        duration_ms: summary.duration_ms,
        error_code: summary.error_code,
        created_at: summary.created_at,
        request_id: row.try_get("request_id")?,
        environment_id: row.try_get("environment_id")?,
        request,
        status_text: row.try_get("status_text")?,
        size_bytes: optional_u64(&row, "response_size_bytes")?,
        response_headers,
        content_type: row.try_get("response_content_type")?,
        response_body: row.try_get("response_body")?,
        response_body_truncated: row.try_get("response_body_truncated")?,
        error_message: row.try_get("error_message")?,
    })
}

/// Deletes one entry; `not_found` if missing.
pub async fn delete(pool: &SqlitePool, id: &str) -> Result<(), AppError> {
    let deleted = sqlx::query("DELETE FROM history_entries WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(not_found());
    }
    Ok(())
}

/// Deletes every entry.
pub async fn clear(pool: &SqlitePool) -> Result<(), AppError> {
    sqlx::query("DELETE FROM history_entries")
        .execute(pool)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_pool;
    use crate::error::NetworkErrorKind;
    use crate::models::environment::Environment;
    use crate::models::request::{KeyValue, RequestDraft};

    fn draft(url: &str) -> RequestDraft {
        RequestDraft {
            url: url.to_owned(),
            headers: vec![KeyValue {
                key: "Authorization".into(),
                value: "Bearer {{token}}".into(),
                enabled: true,
            }],
            ..RequestDraft::default()
        }
    }

    fn headers() -> Vec<ResponseHeader> {
        vec![
            ResponseHeader {
                key: "set-cookie".into(),
                value: "a=1".into(),
            },
            ResponseHeader {
                key: "set-cookie".into(),
                value: "b=2".into(),
            },
        ]
    }

    async fn insert_response(
        pool: &SqlitePool,
        request: &RequestDraft,
        body: &ResponseBody,
    ) -> String {
        let headers = headers();
        insert(
            pool,
            &NewHistoryEntry {
                request_id: None,
                environment_id: None,
                request,
                outcome: HistoryOutcome::Response {
                    status: 200,
                    status_text: "OK",
                    duration_ms: 12,
                    size_bytes: 3,
                    headers: &headers,
                    content_type: Some("text/plain"),
                    body,
                },
            },
        )
        .await
        .unwrap()
    }

    fn text(text: &str, truncated: bool) -> ResponseBody {
        ResponseBody::Text {
            text: text.to_owned(),
            truncated,
        }
    }

    async fn count(pool: &SqlitePool) -> i64 {
        sqlx::query_scalar("SELECT COUNT(*) FROM history_entries")
            .fetch_one(pool)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn stores_a_text_response_with_the_unresolved_draft() {
        let pool = test_pool().await;
        let request = draft("{{base}}/users");
        let id = insert_response(&pool, &request, &text("hey", false)).await;

        let entry = get(&pool, &id).await.unwrap();
        assert_eq!(entry.request, request);
        assert_eq!(entry.url, "{{base}}/users");
        assert_eq!(entry.method, HttpMethod::Get);
        assert_eq!(entry.status_code, Some(200));
        assert_eq!(entry.status_text.as_deref(), Some("OK"));
        assert_eq!(entry.duration_ms, Some(12));
        assert_eq!(entry.size_bytes, Some(3));
        assert_eq!(entry.response_headers, Some(headers()));
        assert_eq!(entry.content_type.as_deref(), Some("text/plain"));
        assert_eq!(entry.response_body.as_deref(), Some("hey"));
        assert!(!entry.response_body_truncated);
        assert_eq!(entry.error_code, None);
        assert_eq!(entry.created_at.len(), "2026-11-27T16:38:21.123Z".len());
    }

    #[tokio::test]
    async fn binary_bodies_are_not_stored() {
        let pool = test_pool().await;
        let id = insert_response(&pool, &draft("https://x"), &ResponseBody::Binary {}).await;
        let entry = get(&pool, &id).await.unwrap();
        assert_eq!(entry.response_body, None);
        assert!(!entry.response_body_truncated);
    }

    #[tokio::test]
    async fn long_bodies_are_cut_at_a_character_boundary() {
        let pool = test_pool().await;
        let mut long = "a".repeat(MAX_BODY_BYTES - 1);
        long.push('ç');
        let id = insert_response(&pool, &draft("https://x"), &text(&long, false)).await;
        let entry = get(&pool, &id).await.unwrap();
        assert_eq!(entry.response_body.unwrap().len(), MAX_BODY_BYTES - 1);
        assert!(entry.response_body_truncated);

        let id = insert_response(&pool, &draft("https://x"), &text("short", true)).await;
        assert!(get(&pool, &id).await.unwrap().response_body_truncated);
    }

    #[tokio::test]
    async fn stores_failures_with_their_error() {
        let pool = test_pool().await;
        let error = AppError::network(
            NetworkErrorKind::Connect,
            "Could not connect to the server.",
        );
        let request = draft("https://x");
        let id = insert(
            &pool,
            &NewHistoryEntry {
                request_id: None,
                environment_id: None,
                request: &request,
                outcome: HistoryOutcome::Failure {
                    error: &error,
                    duration_ms: 30,
                },
            },
        )
        .await
        .unwrap();

        let entry = get(&pool, &id).await.unwrap();
        assert_eq!(entry.error_code.as_deref(), Some("network"));
        assert_eq!(
            entry.error_message.as_deref(),
            Some("Could not connect to the server.")
        );
        assert_eq!(entry.status_code, None);
        assert_eq!(entry.status_text, None);
        assert_eq!(entry.size_bytes, None);
        assert_eq!(entry.response_headers, None);
        assert_eq!(entry.duration_ms, Some(30));
    }

    #[tokio::test]
    async fn links_only_to_rows_that_exist() {
        let pool = test_pool().await;
        let environment = crate::db::environments::save(
            &pool,
            &Environment {
                id: None,
                group_id: None,
                name: "Dev".into(),
                is_active: false,
                variables: vec![],
            },
        )
        .await
        .unwrap();
        let request = draft("https://x");
        let body = text("", false);
        let id = insert(
            &pool,
            &NewHistoryEntry {
                request_id: Some("deleted-request"),
                environment_id: environment.id.as_deref(),
                request: &request,
                outcome: HistoryOutcome::Response {
                    status: 204,
                    status_text: "No Content",
                    duration_ms: 1,
                    size_bytes: 0,
                    headers: &[],
                    content_type: None,
                    body: &body,
                },
            },
        )
        .await
        .unwrap();
        let entry = get(&pool, &id).await.unwrap();
        assert_eq!(entry.request_id, None);
        assert_eq!(entry.environment_id, environment.id);
    }

    #[tokio::test]
    async fn prune_keeps_the_newest_up_to_a_lower_limit() {
        let pool = test_pool().await;
        let request = draft("https://x");
        let body = text("", false);
        let mut ids = Vec::new();
        for _ in 0..5 {
            ids.push(insert_response(&pool, &request, &body).await);
        }
        prune(&pool, 2).await.unwrap();
        assert_eq!(count(&pool).await, 2);
        assert!(get(&pool, &ids[4]).await.is_ok());
        assert!(get(&pool, &ids[3]).await.is_ok());
        assert_eq!(
            get(&pool, &ids[2]).await.unwrap_err().code,
            ErrorCode::NotFound
        );
    }

    #[tokio::test]
    async fn keeps_only_the_newest_entries() {
        let pool = test_pool().await;
        let request = draft("https://x");
        let body = text("", false);
        let mut ids = Vec::new();
        for _ in 0..(MAX_ENTRIES + 3) {
            ids.push(insert_response(&pool, &request, &body).await);
        }
        assert_eq!(count(&pool).await, MAX_ENTRIES);
        for old in &ids[..3] {
            assert_eq!(get(&pool, old).await.unwrap_err().code, ErrorCode::NotFound);
        }
        assert!(get(&pool, &ids[3]).await.is_ok());
    }

    #[tokio::test]
    async fn lists_newest_first_with_cursor_paging() {
        let pool = test_pool().await;
        let body = text("", false);
        let mut ids = Vec::new();
        for index in 0..5 {
            ids.push(insert_response(&pool, &draft(&format!("https://x/{index}")), &body).await);
        }

        let first = list(&pool, 2, None).await.unwrap();
        assert_eq!(
            first
                .iter()
                .map(|entry| entry.id.as_str())
                .collect::<Vec<_>>(),
            [ids[4].as_str(), ids[3].as_str()]
        );
        assert_eq!(first[0].url, "https://x/4");
        assert_eq!(first[0].status_code, Some(200));

        let second = list(&pool, 2, Some(&first[1].id)).await.unwrap();
        assert_eq!(
            second
                .iter()
                .map(|entry| entry.id.as_str())
                .collect::<Vec<_>>(),
            [ids[2].as_str(), ids[1].as_str()]
        );
        let last = list(&pool, 200, Some(&ids[0])).await.unwrap();
        assert!(last.is_empty());

        for limit in [0, MAX_PAGE + 1] {
            let error = list(&pool, limit, None).await.unwrap_err();
            assert_eq!(error.details.unwrap()["field"], "limit");
        }
    }

    #[tokio::test]
    async fn unknown_and_corrupt_entries() {
        let pool = test_pool().await;
        assert_eq!(
            get(&pool, "missing").await.unwrap_err().code,
            ErrorCode::NotFound
        );

        let id = insert_response(&pool, &draft("https://x"), &text("", false)).await;
        sqlx::query("UPDATE history_entries SET request_snapshot_json = 'not json'")
            .execute(&pool)
            .await
            .unwrap();
        let error = get(&pool, &id).await.unwrap_err();
        assert_eq!(error.code, ErrorCode::Database);
    }

    #[tokio::test]
    async fn delete_and_clear() {
        let pool = test_pool().await;
        let body = text("", false);
        let first = insert_response(&pool, &draft("https://x"), &body).await;
        insert_response(&pool, &draft("https://y"), &body).await;

        delete(&pool, &first).await.unwrap();
        assert_eq!(count(&pool).await, 1);
        assert_eq!(
            delete(&pool, &first).await.unwrap_err().code,
            ErrorCode::NotFound
        );

        clear(&pool).await.unwrap();
        assert_eq!(count(&pool).await, 0);
        clear(&pool).await.unwrap();
    }
}
