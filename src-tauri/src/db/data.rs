//! Whole-database actions on the user's data (ADR-0016).

use sqlx::SqlitePool;

use crate::error::AppError;

/// Deletes every collection (with its folders and requests), environment
/// group, environment (with their variables), history entry, and the tab
/// session, in one transaction. `app_settings` is kept.
pub async fn reset(pool: &SqlitePool) -> Result<(), AppError> {
    let mut tx = pool.begin().await?;
    for statement in [
        "DELETE FROM tab_session",
        "DELETE FROM history_entries",
        "DELETE FROM collections",
        "DELETE FROM environments",
        "DELETE FROM environment_groups",
    ] {
        sqlx::query(statement).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_pool;

    async fn count(pool: &SqlitePool, table: &str) -> i64 {
        let query = match table {
            "collections" => "SELECT COUNT(*) FROM collections",
            "folders" => "SELECT COUNT(*) FROM folders",
            "requests" => "SELECT COUNT(*) FROM requests",
            "environments" => "SELECT COUNT(*) FROM environments",
            "environment_variables" => "SELECT COUNT(*) FROM environment_variables",
            "environment_groups" => "SELECT COUNT(*) FROM environment_groups",
            "environment_group_variables" => "SELECT COUNT(*) FROM environment_group_variables",
            "history_entries" => "SELECT COUNT(*) FROM history_entries",
            "tab_session" => "SELECT COUNT(*) FROM tab_session",
            "app_settings" => "SELECT COUNT(*) FROM app_settings",
            other => panic!("unexpected table {other}"),
        };
        sqlx::query_scalar(query).fetch_one(pool).await.unwrap()
    }

    #[tokio::test]
    async fn reset_deletes_user_data_and_keeps_settings() {
        let pool = test_pool().await;
        for sql in [
            "INSERT INTO collections (id, name, sort_order, created_at, updated_at) \
             VALUES ('c1', 'C', 0, '2026-12-07T00:00:00.000Z', '2026-12-07T00:00:00.000Z')",
            "INSERT INTO folders (id, collection_id, parent_folder_id, name, sort_order, \
             created_at, updated_at) VALUES ('f1', 'c1', NULL, 'F', 0, '', '')",
            "INSERT INTO requests (id, collection_id, folder_id, name, method, url, params_json, \
             headers_json, body_json, auth_json, sort_order, created_at, updated_at) VALUES \
             ('r1', 'c1', 'f1', 'R', 'GET', 'u', '[]', '[]', '{}', '{}', 0, '', '')",
            "INSERT INTO environment_groups (id, name, sort_order, created_at, updated_at) \
             VALUES ('g1', 'G', 0, '', '')",
            "INSERT INTO environment_group_variables (id, group_id, key, value, sort_order) \
             VALUES ('gv1', 'g1', 'k', 'v', 0)",
            "INSERT INTO environments (id, group_id, name, is_active, sort_order, created_at, \
             updated_at) VALUES ('e1', 'g1', 'E', 1, 0, '', '')",
            "INSERT INTO environments (id, group_id, name, is_active, sort_order, created_at, \
             updated_at) VALUES ('e2', NULL, 'Loose', 0, 0, '', '')",
            "INSERT INTO environment_variables (id, environment_id, key, value, sort_order) \
             VALUES ('v1', 'e2', 'k', 'v', 0)",
            "INSERT INTO history_entries (id, request_id, environment_id, \
             request_snapshot_json, method, url, created_at) \
             VALUES ('h1', 'r1', 'e1', '{}', 'GET', 'u', '')",
            "INSERT INTO app_settings (key, value_json) VALUES ('ui.theme', '\"dark\"')",
        ] {
            sqlx::query(sql).execute(&pool).await.unwrap();
        }
        sqlx::query(
            "INSERT INTO tab_session (id, request_id, title, draft_json, position, is_active) \
             VALUES ('t1', 'r1', 'T', NULL, 0, 1)",
        )
        .execute(&pool)
        .await
        .unwrap();

        reset(&pool).await.unwrap();

        for table in [
            "collections",
            "folders",
            "requests",
            "environments",
            "environment_variables",
            "environment_groups",
            "environment_group_variables",
            "history_entries",
            "tab_session",
        ] {
            assert_eq!(count(&pool, table).await, 0, "{table}");
        }
        assert_eq!(count(&pool, "app_settings").await, 1);
    }
}
