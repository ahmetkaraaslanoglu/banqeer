//! `environments` and `environment_variables` queries.
//!
//! Variable values can be secrets (ADR-0008): nothing here logs names, keys,
//! or values, and error messages never include them.

use std::collections::{HashMap, HashSet};

use sqlx::{SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::db::now_sql;
use crate::error::{AppError, ErrorCode};
use crate::models::environment::{Environment, EnvironmentVariable};
use crate::variables::Variables;

type EnvironmentRow = (String, String, bool);
type VariableRow = (String, String, String, String, bool, bool);

fn not_found() -> AppError {
    AppError::new(ErrorCode::NotFound, "The environment was not found.")
}

fn variable_from_row(row: VariableRow) -> (String, EnvironmentVariable) {
    let (environment_id, id, key, value, is_secret, enabled) = row;
    (
        environment_id,
        EnvironmentVariable {
            id: Some(id),
            key,
            value,
            is_secret,
            enabled,
        },
    )
}

/// All environments by `sort_order`, each with its variables by `sort_order`.
pub async fn list(pool: &SqlitePool) -> Result<Vec<Environment>, AppError> {
    let mut conn = pool.acquire().await?;
    list_in(&mut conn).await
}

async fn list_in(conn: &mut SqliteConnection) -> Result<Vec<Environment>, AppError> {
    let environments: Vec<EnvironmentRow> =
        sqlx::query_as("SELECT id, name, is_active FROM environments ORDER BY sort_order, id")
            .fetch_all(&mut *conn)
            .await?;
    let variables: Vec<VariableRow> = sqlx::query_as(
        "SELECT environment_id, id, key, value, is_secret, enabled \
         FROM environment_variables ORDER BY environment_id, sort_order",
    )
    .fetch_all(&mut *conn)
    .await?;

    let mut by_environment: HashMap<String, Vec<EnvironmentVariable>> = HashMap::new();
    for row in variables {
        let (environment_id, variable) = variable_from_row(row);
        by_environment
            .entry(environment_id)
            .or_default()
            .push(variable);
    }

    Ok(environments
        .into_iter()
        .map(|(id, name, is_active)| Environment {
            variables: by_environment.remove(&id).unwrap_or_default(),
            id: Some(id),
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
        sqlx::query_as("SELECT id, name, is_active FROM environments WHERE id = ?")
            .bind(id)
            .fetch_optional(&mut *conn)
            .await?;
    let (id, name, is_active) = row.ok_or_else(not_found)?;
    let variables: Vec<VariableRow> = sqlx::query_as(
        "SELECT environment_id, id, key, value, is_secret, enabled \
         FROM environment_variables WHERE environment_id = ? ORDER BY sort_order",
    )
    .bind(&id)
    .fetch_all(&mut *conn)
    .await?;
    Ok(Environment {
        variables: variables
            .into_iter()
            .map(|row| variable_from_row(row).1)
            .collect(),
        id: Some(id),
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

/// Creates (`id = null`) or updates an environment and replaces its variable
/// set, in one transaction. The input `is_active` is ignored. Returns the
/// stored environment.
pub async fn save(pool: &SqlitePool, environment: &Environment) -> Result<Environment, AppError> {
    environment.validate()?;
    let name = environment.name.trim();

    let mut tx = pool.begin().await?;

    let same_name: Option<String> =
        sqlx::query_scalar("SELECT id FROM environments WHERE name = ? AND id IS NOT ?")
            .bind(name)
            .bind(environment.id.as_deref())
            .fetch_optional(&mut *tx)
            .await?;
    if same_name.is_some() {
        return Err(AppError::new(
            ErrorCode::Conflict,
            "An environment with this name already exists.",
        )
        .with_detail("field", "name"));
    }

    let id = match &environment.id {
        None => {
            let id = Uuid::now_v7().to_string();
            sqlx::query(concat!(
                "INSERT INTO environments (id, name, is_active, sort_order, created_at, updated_at) ",
                "VALUES (?, ?, 0, (SELECT COALESCE(MAX(sort_order) + 1, 0) FROM environments), ",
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
                "UPDATE environments SET name = ?, updated_at = ",
                now_sql!(),
                " WHERE id = ?"
            ))
            .bind(name)
            .bind(id)
            .execute(&mut *tx)
            .await?;
            if updated.rows_affected() == 0 {
                return Err(not_found());
            }
            id.clone()
        }
    };

    let owned_ids: HashSet<String> =
        sqlx::query_scalar("SELECT id FROM environment_variables WHERE environment_id = ?")
            .bind(&id)
            .fetch_all(&mut *tx)
            .await?
            .into_iter()
            .collect();
    for (index, variable) in environment.variables.iter().enumerate() {
        if let Some(variable_id) = &variable.id
            && !owned_ids.contains(variable_id)
        {
            return Err(AppError::validation(
                format!("variables.{index}.id"),
                "The variable does not belong to this environment.",
            ));
        }
    }

    sqlx::query("DELETE FROM environment_variables WHERE environment_id = ?")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    for (index, variable) in environment.variables.iter().enumerate() {
        let variable_id = variable
            .id
            .clone()
            .unwrap_or_else(|| Uuid::now_v7().to_string());
        let sort_order = i64::try_from(index)
            .map_err(|_| AppError::validation("variables", "Too many variables."))?;
        sqlx::query(
            "INSERT INTO environment_variables \
             (id, environment_id, key, value, is_secret, enabled, sort_order) \
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(variable_id)
        .bind(&id)
        .bind(&variable.key)
        .bind(&variable.value)
        .bind(variable.is_secret)
        .bind(variable.enabled)
        .bind(sort_order)
        .execute(&mut *tx)
        .await?;
    }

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

/// The enabled variables of `environment_id` for resolution (secret ones
/// included). `None` (no active environment) resolves nothing.
pub async fn load_variables(
    pool: &SqlitePool,
    environment_id: Option<&str>,
) -> Result<Variables, AppError> {
    let Some(environment_id) = environment_id else {
        return Ok(Variables::empty());
    };
    let mut conn = pool.acquire().await?;
    if !exists(&mut conn, environment_id).await? {
        return Err(not_found());
    }
    let pairs: Vec<(String, String)> = sqlx::query_as(
        "SELECT key, value FROM environment_variables \
         WHERE environment_id = ? AND enabled = 1 ORDER BY sort_order",
    )
    .bind(environment_id)
    .fetch_all(&mut *conn)
    .await?;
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
}
