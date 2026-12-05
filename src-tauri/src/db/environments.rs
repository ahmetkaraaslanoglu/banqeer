//! `environments`, `environment_variables`, `environment_groups`, and
//! `environment_group_variables` queries (ADR-0014).
//!
//! Variable values can be secrets (ADR-0008): nothing here logs names, keys,
//! or values, and error messages never include them.

use std::collections::{HashMap, HashSet};

use sqlx::{SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::db::now_sql;
use crate::error::{AppError, ErrorCode};
use crate::models::environment::{Environment, EnvironmentGroup, EnvironmentVariable};
use crate::variables::Variables;

type EnvironmentRow = (String, Option<String>, String, bool);
type GroupRow = (String, String);
type VariableRow = (String, String, String, String, bool, bool);

fn not_found() -> AppError {
    AppError::new(ErrorCode::NotFound, "The environment was not found.")
}

fn group_not_found() -> AppError {
    AppError::new(ErrorCode::NotFound, "The environment group was not found.")
}

/// Which table a variable set belongs to. Static SQL per owner (no `format!`).
#[derive(Clone, Copy)]
enum Owner {
    Environment,
    Group,
}

impl Owner {
    fn select_all(self) -> &'static str {
        match self {
            Owner::Environment => {
                "SELECT environment_id, id, key, value, is_secret, enabled \
                 FROM environment_variables ORDER BY environment_id, sort_order"
            }
            Owner::Group => {
                "SELECT group_id, id, key, value, is_secret, enabled \
                 FROM environment_group_variables ORDER BY group_id, sort_order"
            }
        }
    }

    fn select_one(self) -> &'static str {
        match self {
            Owner::Environment => {
                "SELECT environment_id, id, key, value, is_secret, enabled \
                 FROM environment_variables WHERE environment_id = ? ORDER BY sort_order"
            }
            Owner::Group => {
                "SELECT group_id, id, key, value, is_secret, enabled \
                 FROM environment_group_variables WHERE group_id = ? ORDER BY sort_order"
            }
        }
    }

    fn select_ids(self) -> &'static str {
        match self {
            Owner::Environment => "SELECT id FROM environment_variables WHERE environment_id = ?",
            Owner::Group => "SELECT id FROM environment_group_variables WHERE group_id = ?",
        }
    }

    fn delete_all(self) -> &'static str {
        match self {
            Owner::Environment => "DELETE FROM environment_variables WHERE environment_id = ?",
            Owner::Group => "DELETE FROM environment_group_variables WHERE group_id = ?",
        }
    }

    fn insert(self) -> &'static str {
        match self {
            Owner::Environment => {
                "INSERT INTO environment_variables \
                 (id, environment_id, key, value, is_secret, enabled, sort_order) \
                 VALUES (?, ?, ?, ?, ?, ?, ?)"
            }
            Owner::Group => {
                "INSERT INTO environment_group_variables \
                 (id, group_id, key, value, is_secret, enabled, sort_order) \
                 VALUES (?, ?, ?, ?, ?, ?, ?)"
            }
        }
    }

    fn foreign_id_message(self) -> &'static str {
        match self {
            Owner::Environment => "The variable does not belong to this environment.",
            Owner::Group => "The variable does not belong to this group.",
        }
    }
}

fn variable_from_row(row: VariableRow) -> (String, EnvironmentVariable) {
    let (owner_id, id, key, value, is_secret, enabled) = row;
    (
        owner_id,
        EnvironmentVariable {
            id: Some(id),
            key,
            value,
            is_secret,
            enabled,
        },
    )
}

async fn variables_by_owner(
    conn: &mut SqliteConnection,
    owner: Owner,
) -> Result<HashMap<String, Vec<EnvironmentVariable>>, AppError> {
    let rows: Vec<VariableRow> = sqlx::query_as(owner.select_all())
        .fetch_all(&mut *conn)
        .await?;
    let mut by_owner: HashMap<String, Vec<EnvironmentVariable>> = HashMap::new();
    for row in rows {
        let (owner_id, variable) = variable_from_row(row);
        by_owner.entry(owner_id).or_default().push(variable);
    }
    Ok(by_owner)
}

async fn variables_of(
    conn: &mut SqliteConnection,
    owner: Owner,
    id: &str,
) -> Result<Vec<EnvironmentVariable>, AppError> {
    let rows: Vec<VariableRow> = sqlx::query_as(owner.select_one())
        .bind(id)
        .fetch_all(&mut *conn)
        .await?;
    Ok(rows
        .into_iter()
        .map(|row| variable_from_row(row).1)
        .collect())
}

/// Replaces the variable set of `id`, keeping existing ids; ids of other
/// owners are rejected before anything is written.
async fn replace_variables(
    conn: &mut SqliteConnection,
    owner: Owner,
    id: &str,
    variables: &[EnvironmentVariable],
) -> Result<(), AppError> {
    let owned_ids: HashSet<String> = sqlx::query_scalar(owner.select_ids())
        .bind(id)
        .fetch_all(&mut *conn)
        .await?
        .into_iter()
        .collect();
    for (index, variable) in variables.iter().enumerate() {
        if let Some(variable_id) = &variable.id
            && !owned_ids.contains(variable_id)
        {
            return Err(AppError::validation(
                format!("variables.{index}.id"),
                owner.foreign_id_message(),
            ));
        }
    }

    sqlx::query(owner.delete_all())
        .bind(id)
        .execute(&mut *conn)
        .await?;
    for (index, variable) in variables.iter().enumerate() {
        let variable_id = variable
            .id
            .clone()
            .unwrap_or_else(|| Uuid::now_v7().to_string());
        let sort_order = i64::try_from(index)
            .map_err(|_| AppError::validation("variables", "Too many variables."))?;
        sqlx::query(owner.insert())
            .bind(variable_id)
            .bind(id)
            .bind(&variable.key)
            .bind(&variable.value)
            .bind(variable.is_secret)
            .bind(variable.enabled)
            .bind(sort_order)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

/// All environments by `sort_order` (within their group), each with its
/// variables by `sort_order`.
pub async fn list(pool: &SqlitePool) -> Result<Vec<Environment>, AppError> {
    let mut conn = pool.acquire().await?;
    let environments: Vec<EnvironmentRow> = sqlx::query_as(
        "SELECT id, group_id, name, is_active FROM environments ORDER BY sort_order, id",
    )
    .fetch_all(&mut *conn)
    .await?;
    let mut by_environment = variables_by_owner(&mut conn, Owner::Environment).await?;

    Ok(environments
        .into_iter()
        .map(|(id, group_id, name, is_active)| Environment {
            variables: by_environment.remove(&id).unwrap_or_default(),
            id: Some(id),
            group_id,
            name,
            is_active,
        })
        .collect())
}

/// One environment with its variables; `not_found` if it does not exist.
pub async fn get(pool: &SqlitePool, id: &str) -> Result<Environment, AppError> {
    let mut conn = pool.acquire().await?;
    get_in(&mut conn, id).await
}

async fn get_in(conn: &mut SqliteConnection, id: &str) -> Result<Environment, AppError> {
    let row: Option<EnvironmentRow> =
        sqlx::query_as("SELECT id, group_id, name, is_active FROM environments WHERE id = ?")
            .bind(id)
            .fetch_optional(&mut *conn)
            .await?;
    let (id, group_id, name, is_active) = row.ok_or_else(not_found)?;
    let variables = variables_of(conn, Owner::Environment, &id).await?;
    Ok(Environment {
        variables,
        id: Some(id),
        group_id,
        name,
        is_active,
    })
}

async fn exists(conn: &mut SqliteConnection, id: &str) -> Result<bool, AppError> {
    let found: Option<i64> = sqlx::query_scalar("SELECT 1 FROM environments WHERE id = ?")
        .bind(id)
        .fetch_optional(&mut *conn)
        .await?;
    Ok(found.is_some())
}

async fn group_exists(conn: &mut SqliteConnection, id: &str) -> Result<bool, AppError> {
    let found: Option<i64> = sqlx::query_scalar("SELECT 1 FROM environment_groups WHERE id = ?")
        .bind(id)
        .fetch_optional(&mut *conn)
        .await?;
    Ok(found.is_some())
}

/// Creates (`id = null`) or updates an environment and replaces its variable
/// set, in one transaction. The input `is_active` is ignored. A new
/// environment, or one whose `group_id` changes, is placed last in its group.
/// Names are unique within a group (ADR-0014). Returns the stored environment.
pub async fn save(pool: &SqlitePool, environment: &Environment) -> Result<Environment, AppError> {
    environment.validate()?;
    let name = environment.name.trim();
    let group_id = environment.group_id.as_deref();

    let mut tx = pool.begin().await?;

    if let Some(group_id) = group_id
        && !group_exists(&mut tx, group_id).await?
    {
        return Err(group_not_found().with_detail("field", "groupId"));
    }

    let same_name: Option<String> = sqlx::query_scalar(
        "SELECT id FROM environments WHERE name = ? AND group_id IS ? AND id IS NOT ?",
    )
    .bind(name)
    .bind(group_id)
    .bind(environment.id.as_deref())
    .fetch_optional(&mut *tx)
    .await?;
    if same_name.is_some() {
        return Err(AppError::new(
            ErrorCode::Conflict,
            "An environment with this name already exists in this group.",
        )
        .with_detail("field", "name"));
    }

    let id = match &environment.id {
        None => {
            let id = Uuid::now_v7().to_string();
            sqlx::query(concat!(
                "INSERT INTO environments ",
                "(id, group_id, name, is_active, sort_order, created_at, updated_at) ",
                "VALUES (?, ?, ?, 0, ",
                "(SELECT COALESCE(MAX(sort_order) + 1, 0) FROM environments WHERE group_id IS ?), ",
                now_sql!(),
                ", ",
                now_sql!(),
                ")"
            ))
            .bind(&id)
            .bind(group_id)
            .bind(name)
            .bind(group_id)
            .execute(&mut *tx)
            .await?;
            id
        }
        Some(id) => {
            let current: Option<Option<String>> =
                sqlx::query_scalar("SELECT group_id FROM environments WHERE id = ?")
                    .bind(id)
                    .fetch_optional(&mut *tx)
                    .await?;
            let current = current.ok_or_else(not_found)?;
            if current.as_deref() == group_id {
                sqlx::query(concat!(
                    "UPDATE environments SET name = ?, updated_at = ",
                    now_sql!(),
                    " WHERE id = ?"
                ))
                .bind(name)
                .bind(id)
                .execute(&mut *tx)
                .await?;
            } else {
                sqlx::query(concat!(
                    "UPDATE environments SET name = ?, group_id = ?, ",
                    "sort_order = (SELECT COALESCE(MAX(sort_order) + 1, 0) ",
                    "FROM environments WHERE group_id IS ?), updated_at = ",
                    now_sql!(),
                    " WHERE id = ?"
                ))
                .bind(name)
                .bind(group_id)
                .bind(group_id)
                .bind(id)
                .execute(&mut *tx)
                .await?;
            }
            id.clone()
        }
    };

    replace_variables(&mut tx, Owner::Environment, &id, &environment.variables).await?;

    let stored = get_in(&mut tx, &id).await?;
    tx.commit().await?;
    Ok(stored)
}

/// Deletes an environment; its variables are removed by `ON DELETE CASCADE`
/// and history entries keep `environment_id = NULL`.
pub async fn delete(pool: &SqlitePool, id: &str) -> Result<(), AppError> {
    let deleted = sqlx::query("DELETE FROM environments WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(not_found());
    }
    Ok(())
}

/// Makes `id` the only active environment, or clears the active flag when
/// `None`. One transaction; an unknown id changes nothing.
pub async fn set_active(pool: &SqlitePool, id: Option<&str>) -> Result<(), AppError> {
    let mut tx = pool.begin().await?;
    if let Some(id) = id
        && !exists(&mut tx, id).await?
    {
        return Err(not_found());
    }
    // Clear first so `environments_one_active` holds at every step.
    sqlx::query("UPDATE environments SET is_active = 0 WHERE is_active = 1")
        .execute(&mut *tx)
        .await?;
    if let Some(id) = id {
        sqlx::query("UPDATE environments SET is_active = 1 WHERE id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// All groups by `sort_order`, each with its variables by `sort_order`.
pub async fn list_groups(pool: &SqlitePool) -> Result<Vec<EnvironmentGroup>, AppError> {
    let mut conn = pool.acquire().await?;
    let groups: Vec<GroupRow> =
        sqlx::query_as("SELECT id, name FROM environment_groups ORDER BY sort_order, id")
            .fetch_all(&mut *conn)
            .await?;
    let mut by_group = variables_by_owner(&mut conn, Owner::Group).await?;
    Ok(groups
        .into_iter()
        .map(|(id, name)| EnvironmentGroup {
            variables: by_group.remove(&id).unwrap_or_default(),
            id: Some(id),
            name,
        })
        .collect())
}

async fn get_group_in(conn: &mut SqliteConnection, id: &str) -> Result<EnvironmentGroup, AppError> {
    let row: Option<GroupRow> =
        sqlx::query_as("SELECT id, name FROM environment_groups WHERE id = ?")
            .bind(id)
            .fetch_optional(&mut *conn)
            .await?;
    let (id, name) = row.ok_or_else(group_not_found)?;
    let variables = variables_of(conn, Owner::Group, &id).await?;
    Ok(EnvironmentGroup {
        variables,
        id: Some(id),
        name,
    })
}

/// Creates (`id = null`, placed last) or updates a group and replaces its
/// variable set, in one transaction. Group names are unique.
pub async fn save_group(
    pool: &SqlitePool,
    group: &EnvironmentGroup,
) -> Result<EnvironmentGroup, AppError> {
    group.validate()?;
    let name = group.name.trim();

    let mut tx = pool.begin().await?;

    let same_name: Option<String> =
        sqlx::query_scalar("SELECT id FROM environment_groups WHERE name = ? AND id IS NOT ?")
            .bind(name)
            .bind(group.id.as_deref())
            .fetch_optional(&mut *tx)
            .await?;
    if same_name.is_some() {
        return Err(AppError::new(
            ErrorCode::Conflict,
            "A group with this name already exists.",
        )
        .with_detail("field", "name"));
    }

    let id = match &group.id {
        None => {
            let id = Uuid::now_v7().to_string();
            sqlx::query(concat!(
                "INSERT INTO environment_groups (id, name, sort_order, created_at, updated_at) ",
                "VALUES (?, ?, (SELECT COALESCE(MAX(sort_order) + 1, 0) FROM environment_groups), ",
                now_sql!(),
                ", ",
                now_sql!(),
                ")"
            ))
            .bind(&id)
            .bind(name)
            .execute(&mut *tx)
            .await?;
            id
        }
        Some(id) => {
            let updated = sqlx::query(concat!(
                "UPDATE environment_groups SET name = ?, updated_at = ",
                now_sql!(),
                " WHERE id = ?"
            ))
            .bind(name)
            .bind(id)
            .execute(&mut *tx)
            .await?;
            if updated.rows_affected() == 0 {
                return Err(group_not_found());
            }
            id.clone()
        }
    };

    replace_variables(&mut tx, Owner::Group, &id, &group.variables).await?;

    let stored = get_group_in(&mut tx, &id).await?;
    tx.commit().await?;
    Ok(stored)
}

/// Deletes a group with its variables, its environments, and their variables
/// (`ON DELETE CASCADE`); history entries keep `environment_id = NULL`.
pub async fn delete_group(pool: &SqlitePool, id: &str) -> Result<(), AppError> {
    let deleted = sqlx::query("DELETE FROM environment_groups WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(group_not_found());
    }
    Ok(())
}

/// The variables of `environment_id` for resolution (secret ones included):
/// its group's enabled variables, then its own enabled variables, which win
/// on the same key (ADR-0014). `None` (no active environment) resolves
/// nothing.
pub async fn load_variables(
    pool: &SqlitePool,
    environment_id: Option<&str>,
) -> Result<Variables, AppError> {
    let Some(environment_id) = environment_id else {
        return Ok(Variables::empty());
    };
    let mut conn = pool.acquire().await?;
    let group_id: Option<Option<String>> =
        sqlx::query_scalar("SELECT group_id FROM environments WHERE id = ?")
            .bind(environment_id)
            .fetch_optional(&mut *conn)
            .await?;
    let group_id = group_id.ok_or_else(not_found)?;

    let mut pairs: Vec<(String, String)> = Vec::new();
    if let Some(group_id) = group_id {
        pairs = sqlx::query_as(
            "SELECT key, value FROM environment_group_variables \
             WHERE group_id = ? AND enabled = 1 ORDER BY sort_order",
        )
        .bind(group_id)
        .fetch_all(&mut *conn)
        .await?;
    }
    let own: Vec<(String, String)> = sqlx::query_as(
        "SELECT key, value FROM environment_variables \
         WHERE environment_id = ? AND enabled = 1 ORDER BY sort_order",
    )
    .bind(environment_id)
    .fetch_all(&mut *conn)
    .await?;
    // Later pairs win in `from_pairs`, so the environment overrides the group.
    pairs.extend(own);
    Ok(Variables::from_pairs(pairs))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_pool;

    fn variable(id: Option<&str>, key: &str, value: &str) -> EnvironmentVariable {
        EnvironmentVariable {
            id: id.map(str::to_owned),
            key: key.to_owned(),
            value: value.to_owned(),
            is_secret: false,
            enabled: true,
        }
    }

    fn new_env(name: &str, variables: Vec<EnvironmentVariable>) -> Environment {
        Environment {
            id: None,
            group_id: None,
            name: name.to_owned(),
            is_active: false,
            variables,
        }
    }

    fn keys(environment: &Environment) -> Vec<&str> {
        environment
            .variables
            .iter()
            .map(|variable| variable.key.as_str())
            .collect()
    }

    fn id_of(environment: &Environment, key: &str) -> String {
        environment
            .variables
            .iter()
            .find(|variable| variable.key == key)
            .and_then(|variable| variable.id.clone())
            .unwrap()
    }

    async fn count(pool: &SqlitePool, table: &str) -> i64 {
        let query = match table {
            "environments" => "SELECT COUNT(*) FROM environments",
            "environment_variables" => "SELECT COUNT(*) FROM environment_variables",
            other => panic!("unexpected table {other}"),
        };
        sqlx::query_scalar(query).fetch_one(pool).await.unwrap()
    }

    async fn active_ids(pool: &SqlitePool) -> Vec<String> {
        list(pool)
            .await
            .unwrap()
            .into_iter()
            .filter(|environment| environment.is_active)
            .filter_map(|environment| environment.id)
            .collect()
    }

    fn assert_code(error: &AppError, code: ErrorCode, field: Option<&str>) {
        assert_eq!(error.code, code);
        let actual = error
            .details
            .as_ref()
            .and_then(|details| details.get("field"))
            .and_then(|value| value.as_str());
        assert_eq!(actual, field);
    }

    #[tokio::test]
    async fn create_returns_ids_trimmed_name_and_input_order() {
        let pool = test_pool().await;
        let mut input = new_env(
            "  Dev  ",
            vec![variable(None, "b", "2"), variable(None, "a", "1")],
        );
        input.is_active = true;

        let stored = save(&pool, &input).await.unwrap();

        assert!(stored.id.is_some());
        assert_eq!(stored.name, "Dev");
        assert!(!stored.is_active, "isActive is ignored on save");
        assert_eq!(keys(&stored), ["b", "a"]);
        assert!(
            stored
                .variables
                .iter()
                .all(|variable| variable.id.is_some())
        );
        assert_eq!(list(&pool).await.unwrap(), vec![stored]);

        let (created, updated): (String, String) =
            sqlx::query_as("SELECT created_at, updated_at FROM environments")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(created.len(), "2026-11-27T16:38:21.123Z".len());
        assert!(created.ends_with('Z'));
        assert_eq!(created, updated);
    }

    #[tokio::test]
    async fn new_environments_are_listed_last() {
        let pool = test_pool().await;
        for name in ["Zeta", "Alpha", "Mid"] {
            save(&pool, &new_env(name, vec![])).await.unwrap();
        }
        let names: Vec<String> = list(&pool)
            .await
            .unwrap()
            .into_iter()
            .map(|environment| environment.name)
            .collect();
        assert_eq!(names, ["Zeta", "Alpha", "Mid"]);
    }

    #[tokio::test]
    async fn update_keeps_ids_assigns_new_ones_drops_and_reorders() {
        let pool = test_pool().await;
        let created = save(
            &pool,
            &new_env(
                "Dev",
                vec![variable(None, "a", "1"), variable(None, "b", "2")],
            ),
        )
        .await
        .unwrap();
        let a_id = id_of(&created, "a");

        let mut input = created.clone();
        input.name = "Development".into();
        input.is_active = true;
        input.variables = vec![
            variable(None, "c", "3"),
            variable(Some(&a_id), "a", "changed"),
        ];
        let updated = save(&pool, &input).await.unwrap();

        assert_eq!(updated.id, created.id);
        assert_eq!(updated.name, "Development");
        assert!(!updated.is_active);
        assert_eq!(keys(&updated), ["c", "a"]);
        assert_eq!(id_of(&updated, "a"), a_id);
        assert_eq!(updated.variables[1].value, "changed");
        assert_ne!(id_of(&updated, "c"), a_id);
        assert_eq!(count(&pool, "environment_variables").await, 2);
        assert_eq!(
            get(&pool, created.id.as_deref().unwrap()).await.unwrap(),
            updated
        );
    }

    #[tokio::test]
    async fn duplicate_names_conflict_but_own_name_is_allowed() {
        let pool = test_pool().await;
        let dev = save(&pool, &new_env("Dev", vec![])).await.unwrap();
        let prod = save(&pool, &new_env("Prod", vec![])).await.unwrap();

        let error = save(&pool, &new_env(" Dev ", vec![])).await.unwrap_err();
        assert_code(&error, ErrorCode::Conflict, Some("name"));

        let mut rename = prod.clone();
        rename.name = "Dev".into();
        let error = save(&pool, &rename).await.unwrap_err();
        assert_code(&error, ErrorCode::Conflict, Some("name"));

        assert!(save(&pool, &dev).await.is_ok());
        assert!(
            save(&pool, &new_env("dev", vec![])).await.is_ok(),
            "case-sensitive"
        );
        assert_eq!(count(&pool, "environments").await, 3);
    }

    #[tokio::test]
    async fn update_of_unknown_id_is_not_found() {
        let pool = test_pool().await;
        let mut input = new_env("Dev", vec![]);
        input.id = Some("missing".into());
        let error = save(&pool, &input).await.unwrap_err();
        assert_code(&error, ErrorCode::NotFound, None);
        assert_eq!(count(&pool, "environments").await, 0);
    }

    #[tokio::test]
    async fn variable_id_from_another_environment_is_rejected_and_nothing_changes() {
        let pool = test_pool().await;
        let dev = save(&pool, &new_env("Dev", vec![variable(None, "a", "1")]))
            .await
            .unwrap();
        let prod = save(&pool, &new_env("Prod", vec![variable(None, "b", "2")]))
            .await
            .unwrap();
        let foreign = id_of(&dev, "a");

        let mut input = prod.clone();
        input.name = "Production".into();
        input.variables = vec![variable(None, "x", "9"), variable(Some(&foreign), "a", "1")];
        let error = save(&pool, &input).await.unwrap_err();
        assert_code(&error, ErrorCode::Validation, Some("variables.1.id"));

        assert_eq!(list(&pool).await.unwrap(), vec![dev, prod]);
    }

    #[tokio::test]
    async fn new_environment_cannot_claim_existing_variable_ids() {
        let pool = test_pool().await;
        let dev = save(&pool, &new_env("Dev", vec![variable(None, "a", "1")]))
            .await
            .unwrap();
        let input = new_env("Copy", vec![variable(Some(&id_of(&dev, "a")), "a", "1")]);
        let error = save(&pool, &input).await.unwrap_err();
        assert_code(&error, ErrorCode::Validation, Some("variables.0.id"));
        assert_eq!(count(&pool, "environments").await, 1);
    }

    #[tokio::test]
    async fn invalid_input_is_rejected_before_writing() {
        let pool = test_pool().await;
        let error = save(&pool, &new_env("Dev", vec![variable(None, "a b", "")]))
            .await
            .unwrap_err();
        assert_code(&error, ErrorCode::Validation, Some("variables.0.key"));
        assert_eq!(count(&pool, "environments").await, 0);
    }

    #[tokio::test]
    async fn delete_cascades_variables_and_keeps_history() {
        let pool = test_pool().await;
        let dev = save(&pool, &new_env("Dev", vec![variable(None, "a", "1")]))
            .await
            .unwrap();
        let id = dev.id.unwrap();
        sqlx::query(
            "INSERT INTO history_entries \
             (id, environment_id, request_snapshot_json, method, url, created_at) \
             VALUES ('h1', ?, '{}', 'GET', 'https://x', '2026-01-01T00:00:00.000Z')",
        )
        .bind(&id)
        .execute(&pool)
        .await
        .unwrap();

        delete(&pool, &id).await.unwrap();

        assert_eq!(count(&pool, "environments").await, 0);
        assert_eq!(count(&pool, "environment_variables").await, 0);
        let history_env: Option<String> =
            sqlx::query_scalar("SELECT environment_id FROM history_entries WHERE id = 'h1'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(history_env, None);

        let error = delete(&pool, &id).await.unwrap_err();
        assert_code(&error, ErrorCode::NotFound, None);
    }

    #[tokio::test]
    async fn set_active_switches_clears_and_rejects_unknown_ids() {
        let pool = test_pool().await;
        let dev = save(&pool, &new_env("Dev", vec![]))
            .await
            .unwrap()
            .id
            .unwrap();
        let prod = save(&pool, &new_env("Prod", vec![]))
            .await
            .unwrap()
            .id
            .unwrap();

        set_active(&pool, Some(&dev)).await.unwrap();
        assert_eq!(active_ids(&pool).await, vec![dev.clone()]);
        set_active(&pool, Some(&prod)).await.unwrap();
        assert_eq!(active_ids(&pool).await, vec![prod.clone()]);
        set_active(&pool, Some(&prod)).await.unwrap();
        assert_eq!(active_ids(&pool).await, vec![prod.clone()]);

        let error = set_active(&pool, Some("missing")).await.unwrap_err();
        assert_code(&error, ErrorCode::NotFound, None);
        assert_eq!(active_ids(&pool).await, vec![prod.clone()]);

        set_active(&pool, None).await.unwrap();
        assert!(active_ids(&pool).await.is_empty());
    }

    #[tokio::test]
    async fn save_keeps_the_active_flag() {
        let pool = test_pool().await;
        let dev = save(&pool, &new_env("Dev", vec![])).await.unwrap();
        set_active(&pool, dev.id.as_deref()).await.unwrap();

        let mut input = dev.clone();
        input.is_active = false;
        let stored = save(&pool, &input).await.unwrap();
        assert!(stored.is_active);
    }

    #[tokio::test]
    async fn deleting_the_active_environment_leaves_none_active() {
        let pool = test_pool().await;
        let dev = save(&pool, &new_env("Dev", vec![]))
            .await
            .unwrap()
            .id
            .unwrap();
        save(&pool, &new_env("Prod", vec![])).await.unwrap();
        set_active(&pool, Some(&dev)).await.unwrap();

        delete(&pool, &dev).await.unwrap();
        assert!(active_ids(&pool).await.is_empty());
    }

    #[tokio::test]
    async fn load_variables_returns_enabled_variables_including_secrets() {
        let pool = test_pool().await;
        let mut secret = variable(None, "token", "s3cret");
        secret.is_secret = true;
        let mut disabled = variable(None, "off", "x");
        disabled.enabled = false;
        let dev = save(
            &pool,
            &new_env(
                "Dev",
                vec![variable(None, "host", "example.com"), secret, disabled],
            ),
        )
        .await
        .unwrap();

        let vars = load_variables(&pool, dev.id.as_deref()).await.unwrap();
        assert_eq!(vars.get("host"), Some("example.com"));
        assert_eq!(vars.get("token"), Some("s3cret"));
        assert_eq!(vars.get("off"), None);

        let none = load_variables(&pool, None).await.unwrap();
        assert_eq!(none.get("host"), None);
        let Err(error) = load_variables(&pool, Some("missing")).await else {
            panic!("expected not_found");
        };
        assert_code(&error, ErrorCode::NotFound, None);
    }

    fn new_group(name: &str, variables: Vec<EnvironmentVariable>) -> EnvironmentGroup {
        EnvironmentGroup {
            id: None,
            name: name.to_owned(),
            variables,
        }
    }

    fn in_group(name: &str, group: &EnvironmentGroup) -> Environment {
        Environment {
            group_id: group.id.clone(),
            ..new_env(name, vec![])
        }
    }

    #[tokio::test]
    async fn groups_are_created_listed_updated_and_conflict_on_name() {
        let pool = test_pool().await;
        let buca = save_group(
            &pool,
            &new_group(" Buca ", vec![variable(None, "baseUrl", "u")]),
        )
        .await
        .unwrap();
        assert_eq!(buca.name, "Buca");
        assert!(buca.variables[0].id.is_some());
        save_group(&pool, &new_group("ABB", vec![])).await.unwrap();

        let names: Vec<String> = list_groups(&pool)
            .await
            .unwrap()
            .into_iter()
            .map(|group| group.name)
            .collect();
        assert_eq!(names, ["Buca", "ABB"]);

        let renamed = save_group(
            &pool,
            &EnvironmentGroup {
                name: "Buca Belediyesi".into(),
                ..buca.clone()
            },
        )
        .await
        .unwrap();
        assert_eq!(renamed.variables, buca.variables);

        let error = save_group(&pool, &new_group("ABB", vec![]))
            .await
            .unwrap_err();
        assert_code(&error, ErrorCode::Conflict, Some("name"));
        let error = save_group(
            &pool,
            &EnvironmentGroup {
                id: Some("missing".into()),
                ..new_group("X", vec![])
            },
        )
        .await
        .unwrap_err();
        assert_code(&error, ErrorCode::NotFound, None);
        let error = save_group(&pool, &new_group(" ", vec![]))
            .await
            .unwrap_err();
        assert_code(&error, ErrorCode::Validation, Some("name"));
    }

    #[tokio::test]
    async fn group_variable_ids_cannot_come_from_an_environment() {
        let pool = test_pool().await;
        let dev = save(&pool, &new_env("Dev", vec![variable(None, "a", "1")]))
            .await
            .unwrap();
        let input = new_group("G", vec![variable(Some(&id_of(&dev, "a")), "a", "1")]);
        let error = save_group(&pool, &input).await.unwrap_err();
        assert_code(&error, ErrorCode::Validation, Some("variables.0.id"));
        assert!(list_groups(&pool).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn names_are_unique_per_group() {
        let pool = test_pool().await;
        let buca = save_group(&pool, &new_group("Buca", vec![])).await.unwrap();
        let abb = save_group(&pool, &new_group("ABB", vec![])).await.unwrap();
        let admin = save(&pool, &in_group("Admin", &buca)).await.unwrap();
        assert_eq!(admin.group_id, buca.id);
        save(&pool, &in_group("Admin", &abb)).await.unwrap();
        save(&pool, &new_env("Admin", vec![])).await.unwrap();

        let error = save(&pool, &in_group("Admin", &buca)).await.unwrap_err();
        assert_code(&error, ErrorCode::Conflict, Some("name"));
        let error = save(&pool, &new_env("Admin", vec![])).await.unwrap_err();
        assert_code(&error, ErrorCode::Conflict, Some("name"));
    }

    #[tokio::test]
    async fn unknown_group_is_not_found() {
        let pool = test_pool().await;
        let input = Environment {
            group_id: Some("missing".into()),
            ..new_env("Dev", vec![])
        };
        let error = save(&pool, &input).await.unwrap_err();
        assert_code(&error, ErrorCode::NotFound, Some("groupId"));
        assert_eq!(count(&pool, "environments").await, 0);
    }

    #[tokio::test]
    async fn moving_to_another_group_places_it_last() {
        let pool = test_pool().await;
        let buca = save_group(&pool, &new_group("Buca", vec![])).await.unwrap();
        let abb = save_group(&pool, &new_group("ABB", vec![])).await.unwrap();
        let moved = save(&pool, &new_env("Moved", vec![variable(None, "a", "1")]))
            .await
            .unwrap();
        save(&pool, &in_group("First", &buca)).await.unwrap();
        save(&pool, &in_group("Second", &buca)).await.unwrap();
        save(&pool, &in_group("Other", &abb)).await.unwrap();

        let stored = save(
            &pool,
            &Environment {
                group_id: buca.id.clone(),
                ..moved.clone()
            },
        )
        .await
        .unwrap();
        assert_eq!(stored.group_id, buca.id);
        assert_eq!(stored.variables, moved.variables);

        let in_buca: Vec<String> = list(&pool)
            .await
            .unwrap()
            .into_iter()
            .filter(|environment| environment.group_id == buca.id)
            .map(|environment| environment.name)
            .collect();
        assert_eq!(in_buca, ["First", "Second", "Moved"]);

        // Back out of the group: no conflict with a same-named grouped one.
        save(&pool, &in_group("Moved", &abb)).await.unwrap();
        let ungrouped = save(
            &pool,
            &Environment {
                group_id: None,
                ..stored
            },
        )
        .await
        .unwrap();
        assert_eq!(ungrouped.group_id, None);
    }

    #[tokio::test]
    async fn deleting_a_group_deletes_its_environments() {
        let pool = test_pool().await;
        let buca = save_group(&pool, &new_group("Buca", vec![variable(None, "a", "1")]))
            .await
            .unwrap();
        let admin = save(&pool, &in_group("Admin", &buca)).await.unwrap();
        save(&pool, &new_env("Loose", vec![])).await.unwrap();
        set_active(&pool, admin.id.as_deref()).await.unwrap();

        delete_group(&pool, buca.id.as_deref().unwrap())
            .await
            .unwrap();
        let names: Vec<String> = list(&pool)
            .await
            .unwrap()
            .into_iter()
            .map(|environment| environment.name)
            .collect();
        assert_eq!(names, ["Loose"]);
        assert!(active_ids(&pool).await.is_empty());
        assert!(list_groups(&pool).await.unwrap().is_empty());

        let error = delete_group(&pool, "missing").await.unwrap_err();
        assert_code(&error, ErrorCode::NotFound, None);
    }

    #[tokio::test]
    async fn load_variables_merges_group_then_environment() {
        let pool = test_pool().await;
        let mut group_disabled = variable(None, "groupOff", "x");
        group_disabled.enabled = false;
        let buca = save_group(
            &pool,
            &new_group(
                "Buca",
                vec![
                    variable(None, "baseUrl", "https://buca.example"),
                    variable(None, "token", "group-token"),
                    variable(None, "clientId", "c1"),
                    group_disabled,
                ],
            ),
        )
        .await
        .unwrap();
        let mut own_disabled = variable(None, "clientId", "hidden");
        own_disabled.enabled = false;
        let admin = save(
            &pool,
            &Environment {
                variables: vec![variable(None, "token", "admin-token"), own_disabled],
                ..in_group("Admin", &buca)
            },
        )
        .await
        .unwrap();

        let vars = load_variables(&pool, admin.id.as_deref()).await.unwrap();
        assert_eq!(vars.get("baseUrl"), Some("https://buca.example"));
        assert_eq!(vars.get("token"), Some("admin-token"));
        // A disabled environment variable does not hide the group's value.
        assert_eq!(vars.get("clientId"), Some("c1"));
        assert_eq!(vars.get("groupOff"), None);

        let loose = save(&pool, &new_env("Loose", vec![variable(None, "a", "1")]))
            .await
            .unwrap();
        let vars = load_variables(&pool, loose.id.as_deref()).await.unwrap();
        assert_eq!(vars.get("a"), Some("1"));
        assert_eq!(vars.get("baseUrl"), None);
    }
}
