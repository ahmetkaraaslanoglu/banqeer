//! `tab_session` queries (`database-schema.md#tab_session`).
//!
//! Drafts can contain secrets (ADR-0008): nothing here logs titles or
//! drafts.

use sqlx::SqlitePool;

use crate::error::AppError;
use crate::models::request::RequestDraft;
use crate::models::tab::{TabState, validate_session};

type TabRow = (String, Option<String>, String, Option<String>, i64, bool);

/// The saved session, ordered by position. A draft that does not parse is
/// returned as `None` (a corrupt row must not block startup); only the
/// first active row stays active.
pub async fn load(pool: &SqlitePool) -> Result<Vec<TabState>, AppError> {
    let rows: Vec<TabRow> = sqlx::query_as(concat!(
        "SELECT id, request_id, title, draft_json, position, is_active ",
        "FROM tab_session ORDER BY position, id"
    ))
    .fetch_all(pool)
    .await?;

    let mut seen_active = false;
    Ok(rows
        .into_iter()
        .map(|(id, request_id, title, draft_json, position, is_active)| {
            let draft = draft_json.and_then(|text| {
                serde_json::from_str::<RequestDraft>(&text)
                    .inspect_err(|_| log::warn!("tabs: a saved tab draft could not be read"))
                    .ok()
            });
            let is_active = is_active && !seen_active;
            seen_active |= is_active;
            TabState {
                id,
                request_id,
                title,
                draft,
                position,
                is_active,
            }
        })
        .collect())
}

/// Replaces the whole session in one transaction. The array order is the
/// position; an unknown `request_id` is stored as `NULL`.
pub async fn save(pool: &SqlitePool, tabs: &[TabState]) -> Result<(), AppError> {
    validate_session(tabs)?;
    let mut drafts = Vec::with_capacity(tabs.len());
    for tab in tabs {
        let draft = match &tab.draft {
            Some(draft) => Some(
                serde_json::to_string(draft)
                    .map_err(|_| AppError::internal("Could not encode a tab."))?,
            ),
            None => None,
        };
        drafts.push(draft);
    }

    let mut tx = pool.begin().await?;
    sqlx::query("DELETE FROM tab_session")
        .execute(&mut *tx)
        .await?;
    for (index, (tab, draft)) in tabs.iter().zip(drafts).enumerate() {
        let position = i64::try_from(index).unwrap_or(i64::MAX);
        sqlx::query(concat!(
            "INSERT INTO tab_session (id, request_id, title, draft_json, position, is_active) ",
            "VALUES (?, (SELECT id FROM requests WHERE id = ?), ?, ?, ?, ?)"
        ))
        .bind(&tab.id)
        .bind(&tab.request_id)
        .bind(&tab.title)
        .bind(draft)
        .bind(position)
        .bind(tab.is_active)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::collections::{create_collection, delete_request, save_request};
    use crate::db::test_pool;
    use crate::error::ErrorCode;
    use crate::models::collection::SaveRequestInput;
    use crate::models::request::HttpMethod;

    fn tab(id: &str, request_id: Option<&str>, draft: Option<RequestDraft>) -> TabState {
        TabState {
            id: id.to_owned(),
            request_id: request_id.map(str::to_owned),
            title: format!("Tab {id}"),
            draft,
            position: 99,
            is_active: false,
        }
    }

    fn some_draft(url: &str) -> RequestDraft {
        RequestDraft {
            method: HttpMethod::Post,
            url: url.to_owned(),
            ..RequestDraft::default()
        }
    }

    async fn saved_request(pool: &SqlitePool) -> String {
        let collection = create_collection(pool, "C", None).await.unwrap();
        save_request(
            pool,
            &SaveRequestInput {
                id: None,
                collection_id: collection.id,
                folder_id: None,
                name: "R".into(),
                draft: some_draft("https://x"),
            },
        )
        .await
        .unwrap()
        .id
    }

    #[tokio::test]
    async fn round_trip_uses_the_array_order() {
        let pool = test_pool().await;
        let request = saved_request(&pool).await;
        let mut active = tab("b", None, Some(some_draft("{{base}}/b")));
        active.is_active = true;
        let tabs = vec![
            tab("z", Some(&request), None),
            active,
            tab("a", Some(&request), Some(some_draft("dirty"))),
        ];
        save(&pool, &tabs).await.unwrap();

        let loaded = load(&pool).await.unwrap();
        let expected: Vec<TabState> = tabs
            .into_iter()
            .enumerate()
            .map(|(index, mut tab)| {
                tab.position = index as i64;
                tab
            })
            .collect();
        assert_eq!(loaded, expected);
    }

    #[tokio::test]
    async fn save_replaces_and_links_only_existing_requests() {
        let pool = test_pool().await;
        let request = saved_request(&pool).await;
        save(&pool, &[tab("old", None, None)]).await.unwrap();
        save(
            &pool,
            &[
                tab("n1", Some("missing"), None),
                tab("n2", Some(&request), None),
            ],
        )
        .await
        .unwrap();
        let loaded = load(&pool).await.unwrap();
        assert_eq!(
            loaded.iter().map(|tab| tab.id.as_str()).collect::<Vec<_>>(),
            vec!["n1", "n2"]
        );
        assert_eq!(loaded[0].request_id, None);
        assert_eq!(loaded[1].request_id.as_deref(), Some(request.as_str()));

        delete_request(&pool, &request).await.unwrap();
        assert_eq!(load(&pool).await.unwrap()[1].request_id, None);

        save(&pool, &[]).await.unwrap();
        assert!(load(&pool).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn invalid_sessions_write_nothing() {
        let pool = test_pool().await;
        save(&pool, &[tab("keep", None, None)]).await.unwrap();
        let Err(error) = save(&pool, &[tab("a", None, None), tab("a", None, None)]).await else {
            panic!("expected a validation error");
        };
        assert_eq!(error.code, ErrorCode::Validation);
        assert_eq!(load(&pool).await.unwrap()[0].id, "keep");
    }

    #[tokio::test]
    async fn corrupt_rows_still_load() {
        let pool = test_pool().await;
        sqlx::query(concat!(
            "INSERT INTO tab_session (id, request_id, title, draft_json, position, is_active) ",
            "VALUES ('a', NULL, 'A', '{', 0, 1), ('b', NULL, 'B', NULL, 1, 1)"
        ))
        .execute(&pool)
        .await
        .unwrap();
        let loaded = load(&pool).await.unwrap();
        assert_eq!(loaded[0].draft, None);
        assert!(loaded[0].is_active);
        assert!(!loaded[1].is_active);
    }
}
