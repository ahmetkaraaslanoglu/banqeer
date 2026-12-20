//! Schema tests for `migrations/0001_initial_schema.sql`: tables, indexes,
//! foreign keys, delete actions, and CHECK / UNIQUE constraints
//! (docs/architecture/database-schema.md).

use sqlx::SqlitePool;

use super::test_pool;

const TS: &str = "2026-11-30T10:00:00.000Z";

async fn exec(pool: &SqlitePool, sql: &'static str) -> Result<(), sqlx::Error> {
    sqlx::query(sql).execute(pool).await.map(|_| ())
}

async fn count(pool: &SqlitePool, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(pool).await.unwrap()
}

async fn insert_collection(pool: &SqlitePool, id: &str) {
    sqlx::query(
        "INSERT INTO collections (id, name, sort_order, created_at, updated_at) \
         VALUES (?, ?, 0, ?, ?)",
    )
    .bind(id)
    .bind(id)
    .bind(TS)
    .bind(TS)
    .execute(pool)
    .await
    .unwrap();
}

async fn insert_folder(pool: &SqlitePool, id: &str, collection: &str, parent: Option<&str>) {
    sqlx::query(
        "INSERT INTO folders (id, collection_id, parent_folder_id, name, sort_order, \
         created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)",
    )
    .bind(id)
    .bind(collection)
    .bind(parent)
    .bind(id)
    .bind(TS)
    .bind(TS)
    .execute(pool)
    .await
    .unwrap();
}

async fn try_insert_request(
    pool: &SqlitePool,
    id: &str,
    collection: &str,
    folder: Option<&str>,
    method: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO requests (id, collection_id, folder_id, name, method, url, params_json, \
         headers_json, body_json, auth_json, sort_order, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, 'https://example.test', '[]', '[]', \
         '{\"type\":\"none\"}', '{\"type\":\"none\"}', 0, ?, ?)",
    )
    .bind(id)
    .bind(collection)
    .bind(folder)
    .bind(id)
    .bind(method)
    .bind(TS)
    .bind(TS)
    .execute(pool)
    .await
    .map(|_| ())
}

async fn insert_request(pool: &SqlitePool, id: &str, collection: &str, folder: Option<&str>) {
    try_insert_request(pool, id, collection, folder, "GET")
        .await
        .unwrap();
}

async fn try_insert_environment(
    pool: &SqlitePool,
    id: &str,
    name: &str,
    is_active: i64,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO environments (id, name, is_active, sort_order, created_at, updated_at) \
         VALUES (?, ?, ?, 0, ?, ?)",
    )
    .bind(id)
    .bind(name)
    .bind(is_active)
    .bind(TS)
    .bind(TS)
    .execute(pool)
    .await
    .map(|_| ())
}

async fn try_insert_variable(
    pool: &SqlitePool,
    id: &str,
    environment: &str,
    key: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO environment_variables (id, environment_id, key, value, sort_order) \
         VALUES (?, ?, ?, 'v', 0)",
    )
    .bind(id)
    .bind(environment)
    .bind(key)
    .execute(pool)
    .await
    .map(|_| ())
}

async fn insert_history(pool: &SqlitePool, id: &str, request: Option<&str>, env: Option<&str>) {
    sqlx::query(
        "INSERT INTO history_entries (id, request_id, environment_id, request_snapshot_json, \
         method, url, created_at) VALUES (?, ?, ?, '{}', 'GET', 'https://example.test', ?)",
    )
    .bind(id)
    .bind(request)
    .bind(env)
    .bind(TS)
    .execute(pool)
    .await
    .unwrap();
}

#[tokio::test]
async fn migration_creates_all_tables_and_indexes() {
    let pool = test_pool().await;

    let tables: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'table' \
         AND name NOT LIKE 'sqlite_%' AND name != '_sqlx_migrations' ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        tables,
        [
            "app_settings",
            "collections",
            "environment_group_variables",
            "environment_groups",
            "environment_variables",
            "environments",
            "folders",
            "history_entries",
            "request_examples",
            "requests",
            "tab_session",
        ]
    );

    let indexes: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'index' \
         AND name NOT LIKE 'sqlite_autoindex_%' ORDER BY name",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        indexes,
        [
            "environments_group_idx",
            "environments_group_name",
            "environments_one_active",
            "folders_tree_idx",
            "history_entries_created_at_idx",
            "history_entries_request_id_idx",
            "request_examples_request_idx",
            "requests_tree_idx",
        ]
    );

    assert_eq!(
        count(
            &pool,
            "SELECT COUNT(*) FROM _sqlx_migrations WHERE success = 1"
        )
        .await,
        2
    );
}

#[tokio::test]
async fn foreign_keys_are_enforced() {
    let pool = test_pool().await;
    let result = try_insert_request(&pool, "r1", "missing", None, "GET").await;
    assert!(result.is_err(), "request with unknown collection must fail");
}

#[tokio::test]
async fn deleting_collection_cascades_to_folders_and_requests() {
    let pool = test_pool().await;
    insert_collection(&pool, "c1").await;
    insert_folder(&pool, "f1", "c1", None).await;
    insert_folder(&pool, "f2", "c1", Some("f1")).await;
    insert_request(&pool, "r-root", "c1", None).await;
    insert_request(&pool, "r-nested", "c1", Some("f2")).await;

    exec(&pool, "DELETE FROM collections WHERE id = 'c1'")
        .await
        .unwrap();

    assert_eq!(count(&pool, "SELECT COUNT(*) FROM folders").await, 0);
    assert_eq!(count(&pool, "SELECT COUNT(*) FROM requests").await, 0);
}

#[tokio::test]
async fn deleting_folder_cascades_to_subfolders_and_their_requests() {
    let pool = test_pool().await;
    insert_collection(&pool, "c1").await;
    insert_folder(&pool, "f1", "c1", None).await;
    insert_folder(&pool, "f2", "c1", Some("f1")).await;
    insert_folder(&pool, "other", "c1", None).await;
    insert_request(&pool, "r-f1", "c1", Some("f1")).await;
    insert_request(&pool, "r-f2", "c1", Some("f2")).await;
    insert_request(&pool, "r-other", "c1", Some("other")).await;
    insert_request(&pool, "r-root", "c1", None).await;

    exec(&pool, "DELETE FROM folders WHERE id = 'f1'")
        .await
        .unwrap();

    let folders: Vec<String> = sqlx::query_scalar("SELECT id FROM folders ORDER BY id")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert_eq!(folders, ["other"]);
    let requests: Vec<String> = sqlx::query_scalar("SELECT id FROM requests ORDER BY id")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert_eq!(requests, ["r-other", "r-root"]);
}

#[tokio::test]
async fn deleting_request_nulls_history_and_tab_links() {
    let pool = test_pool().await;
    insert_collection(&pool, "c1").await;
    insert_request(&pool, "r1", "c1", None).await;
    insert_history(&pool, "h1", Some("r1"), None).await;
    exec(
        &pool,
        "INSERT INTO tab_session (id, request_id, title, position) VALUES ('t1', 'r1', 'R1', 0)",
    )
    .await
    .unwrap();

    exec(&pool, "DELETE FROM requests WHERE id = 'r1'")
        .await
        .unwrap();

    assert_eq!(
        count(
            &pool,
            "SELECT COUNT(*) FROM history_entries WHERE id = 'h1' AND request_id IS NULL"
        )
        .await,
        1
    );
    assert_eq!(
        count(
            &pool,
            "SELECT COUNT(*) FROM tab_session WHERE id = 't1' AND request_id IS NULL"
        )
        .await,
        1
    );
}

#[tokio::test]
async fn deleting_environment_cascades_variables_and_nulls_history() {
    let pool = test_pool().await;
    try_insert_environment(&pool, "e1", "Dev", 0).await.unwrap();
    try_insert_variable(&pool, "v1", "e1", "token")
        .await
        .unwrap();
    insert_history(&pool, "h1", None, Some("e1")).await;

    exec(&pool, "DELETE FROM environments WHERE id = 'e1'")
        .await
        .unwrap();

    assert_eq!(
        count(&pool, "SELECT COUNT(*) FROM environment_variables").await,
        0
    );
    assert_eq!(
        count(
            &pool,
            "SELECT COUNT(*) FROM history_entries WHERE id = 'h1' AND environment_id IS NULL"
        )
        .await,
        1
    );
}

#[tokio::test]
async fn at_most_one_environment_is_active() {
    let pool = test_pool().await;
    try_insert_environment(&pool, "e1", "One", 0).await.unwrap();
    try_insert_environment(&pool, "e2", "Two", 0).await.unwrap();
    try_insert_environment(&pool, "e3", "Three", 1)
        .await
        .unwrap();

    let second_active = try_insert_environment(&pool, "e4", "Four", 1).await;
    assert!(
        second_active.is_err(),
        "second active environment must fail"
    );

    let activate_other = exec(
        &pool,
        "UPDATE environments SET is_active = 1 WHERE id = 'e1'",
    )
    .await;
    assert!(activate_other.is_err());
}

#[tokio::test]
async fn environment_names_and_variable_keys_are_unique() {
    let pool = test_pool().await;
    try_insert_environment(&pool, "e1", "Dev", 0).await.unwrap();
    try_insert_environment(&pool, "e2", "Prod", 0)
        .await
        .unwrap();
    assert!(try_insert_environment(&pool, "e3", "Dev", 0).await.is_err());

    try_insert_variable(&pool, "v1", "e1", "token")
        .await
        .unwrap();
    assert!(
        try_insert_variable(&pool, "v2", "e1", "token")
            .await
            .is_err()
    );
    try_insert_variable(&pool, "v3", "e2", "token")
        .await
        .unwrap();
}

#[tokio::test]
async fn request_method_is_checked() {
    let pool = test_pool().await;
    insert_collection(&pool, "c1").await;
    for (i, method) in ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]
        .iter()
        .enumerate()
    {
        try_insert_request(&pool, &format!("r{i}"), "c1", None, method)
            .await
            .unwrap();
    }
    assert!(
        try_insert_request(&pool, "bad1", "c1", None, "TRACE")
            .await
            .is_err()
    );
    assert!(
        try_insert_request(&pool, "bad2", "c1", None, "get")
            .await
            .is_err()
    );
}

#[tokio::test]
async fn boolean_columns_reject_values_other_than_zero_and_one() {
    let pool = test_pool().await;
    assert!(try_insert_environment(&pool, "e1", "Dev", 2).await.is_err());

    try_insert_environment(&pool, "e2", "Prod", 0)
        .await
        .unwrap();
    assert!(exec(
        &pool,
        "INSERT INTO environment_variables (id, environment_id, key, value, is_secret, sort_order) \
         VALUES ('v1', 'e2', 'k', 'v', 2, 0)"
    )
    .await
    .is_err());
    assert!(exec(
        &pool,
        "INSERT INTO environment_variables (id, environment_id, key, value, enabled, sort_order) \
         VALUES ('v2', 'e2', 'k2', 'v', 2, 0)"
    )
    .await
    .is_err());
    assert!(
        exec(
            &pool,
            "INSERT INTO tab_session (id, title, position, is_active) VALUES ('t1', 'T', 0, 2)"
        )
        .await
        .is_err()
    );
    assert!(
        exec(
            &pool,
            "INSERT INTO history_entries (id, request_snapshot_json, method, url, \
         response_body_truncated, created_at) VALUES ('h1', '{}', 'GET', 'u', 2, 'x')"
        )
        .await
        .is_err()
    );
}

#[tokio::test]
async fn defaults_apply_when_columns_are_omitted() {
    let pool = test_pool().await;
    exec(
        &pool,
        "INSERT INTO environments (id, name, sort_order, created_at, updated_at) \
         VALUES ('e1', 'Dev', 0, 'x', 'x')",
    )
    .await
    .unwrap();
    try_insert_variable(&pool, "v1", "e1", "k").await.unwrap();

    let (is_active,): (i64,) = sqlx::query_as("SELECT is_active FROM environments")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(is_active, 0);
    let (is_secret, enabled): (i64, i64) =
        sqlx::query_as("SELECT is_secret, enabled FROM environment_variables")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!((is_secret, enabled), (0, 1));
}

#[tokio::test]
async fn migrations_on_file_database_run_once() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(super::DB_FILE_NAME);

    super::open(&path).await.unwrap().close().await;
    let pool = super::open(&path).await.unwrap();
    assert_eq!(
        count(&pool, "SELECT COUNT(*) FROM _sqlx_migrations").await,
        2
    );
    assert_eq!(
        count(
            &pool,
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'requests'"
        )
        .await,
        1
    );
    pool.close().await;
}

async fn insert_group(pool: &SqlitePool, id: &str, name: &str) {
    sqlx::query(
        "INSERT INTO environment_groups (id, name, sort_order, created_at, updated_at) \
         VALUES (?, ?, 0, ?, ?)",
    )
    .bind(id)
    .bind(name)
    .bind(TS)
    .bind(TS)
    .execute(pool)
    .await
    .unwrap();
}

async fn try_insert_grouped_environment(
    pool: &SqlitePool,
    id: &str,
    group: Option<&str>,
    name: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO environments (id, group_id, name, is_active, sort_order, created_at, \
         updated_at) VALUES (?, ?, ?, 0, 0, ?, ?)",
    )
    .bind(id)
    .bind(group)
    .bind(name)
    .bind(TS)
    .bind(TS)
    .execute(pool)
    .await
    .map(|_| ())
}

#[tokio::test]
async fn environment_names_are_unique_per_group() {
    let pool = test_pool().await;
    insert_group(&pool, "g1", "Buca").await;
    insert_group(&pool, "g2", "ABB").await;
    try_insert_grouped_environment(&pool, "e1", Some("g1"), "Admin")
        .await
        .unwrap();
    try_insert_grouped_environment(&pool, "e2", Some("g2"), "Admin")
        .await
        .unwrap();
    try_insert_grouped_environment(&pool, "e3", None, "Admin")
        .await
        .unwrap();
    assert!(
        try_insert_grouped_environment(&pool, "e4", Some("g1"), "Admin")
            .await
            .is_err()
    );
    assert!(
        try_insert_grouped_environment(&pool, "e5", None, "Admin")
            .await
            .is_err()
    );
    assert!(
        try_insert_grouped_environment(&pool, "e6", Some("missing"), "X")
            .await
            .is_err(),
        "unknown group must fail"
    );
    let duplicate_group = exec(
        &pool,
        "INSERT INTO environment_groups (id, name, sort_order, created_at, updated_at) \
         VALUES ('g3', 'Buca', 0, '', '')",
    )
    .await;
    assert!(duplicate_group.is_err());
}

#[tokio::test]
async fn deleting_group_cascades_to_environments_and_variables() {
    let pool = test_pool().await;
    insert_group(&pool, "g1", "Buca").await;
    exec(
        &pool,
        "INSERT INTO environment_group_variables (id, group_id, key, value, sort_order) \
         VALUES ('gv1', 'g1', 'baseUrl', 'u', 0)",
    )
    .await
    .unwrap();
    try_insert_grouped_environment(&pool, "e1", Some("g1"), "Admin")
        .await
        .unwrap();
    try_insert_variable(&pool, "v1", "e1", "token")
        .await
        .unwrap();
    insert_history(&pool, "h1", None, Some("e1")).await;

    exec(&pool, "DELETE FROM environment_groups WHERE id = 'g1'")
        .await
        .unwrap();
    assert_eq!(count(&pool, "SELECT COUNT(*) FROM environments").await, 0);
    assert_eq!(
        count(&pool, "SELECT COUNT(*) FROM environment_variables").await,
        0
    );
    assert_eq!(
        count(&pool, "SELECT COUNT(*) FROM environment_group_variables").await,
        0
    );
    assert_eq!(
        count(
            &pool,
            "SELECT COUNT(*) FROM history_entries WHERE environment_id IS NULL"
        )
        .await,
        1
    );
}

/// SHA-384 of `0001_initial_schema.sql` as released in v1.0.0. Released
/// migrations are never edited (ADR-0009, ADR-0015): a schema change is a
/// new migration that keeps user data. If this test fails, undo the edit
/// to `0001` and add `0002_….sql` instead.
const RELEASED_0001_SHA384: &str = "210f41fb8c04892a92d25162ba0baa66477b8ce6a92993d7a63ea3eb485a508fc3c961e64c51dac00c115bb037006e25";

#[test]
fn released_migration_0001_is_frozen() {
    let migrator = sqlx::migrate!();
    let first = migrator
        .iter()
        .find(|migration| migration.version == 1)
        .unwrap();
    let hex: String = first
        .checksum
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    assert_eq!(
        hex, RELEASED_0001_SHA384,
        "0001_initial_schema.sql was edited after release; add a new migration instead"
    );
}

/// A database created by v1.1 (`0001` only) with data upgrades to `0002`
/// and keeps every row (ADR-0020).
#[tokio::test]
async fn migration_0002_upgrades_a_v1_1_database_and_keeps_data() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(super::DB_FILE_NAME);
    let options = sqlx::sqlite::SqliteConnectOptions::new()
        .filename(&path)
        .create_if_missing(true)
        .foreign_keys(true);
    let old = SqlitePool::connect_with(options).await.unwrap();
    // Apply only `0001`, as v1.1 did.
    let mut v1_1 = sqlx::migrate!();
    let first = v1_1
        .iter()
        .find(|migration| migration.version == 1)
        .unwrap()
        .clone();
    v1_1.migrations = std::borrow::Cow::Owned(vec![first]);
    v1_1.run(&old).await.unwrap();
    insert_collection(&old, "c1").await;
    insert_folder(&old, "f1", "c1", None).await;
    try_insert_request(&old, "r1", "c1", Some("f1"), "GET")
        .await
        .unwrap();
    old.close().await;

    let pool = super::open(&path).await.unwrap();
    assert_eq!(
        count(&pool, "SELECT COUNT(*) FROM _sqlx_migrations").await,
        2
    );
    assert_eq!(count(&pool, "SELECT COUNT(*) FROM collections").await, 1);
    assert_eq!(count(&pool, "SELECT COUNT(*) FROM folders").await, 1);
    assert_eq!(count(&pool, "SELECT COUNT(*) FROM requests").await, 1);
    let descriptions: (Option<String>, Option<String>) = sqlx::query_as(
        "SELECT (SELECT description FROM requests WHERE id = 'r1'), \
         (SELECT description FROM folders WHERE id = 'f1')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(descriptions, (None, None));
    assert_eq!(
        count(&pool, "SELECT COUNT(*) FROM request_examples").await,
        0
    );
}

/// An older banqeer opening a database migrated by a newer one still starts
/// (unknown applied migrations are ignored).
#[tokio::test]
async fn migrations_from_a_newer_version_are_tolerated() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(super::DB_FILE_NAME);
    super::open(&path).await.unwrap().close().await;

    let pool = super::open(&path).await.unwrap();
    sqlx::query(
        "INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time) \
         VALUES (9999, 'from a newer version', TRUE, x'00', 0)",
    )
    .execute(&pool)
    .await
    .unwrap();
    pool.close().await;

    let reopened = super::open(&path).await.unwrap();
    assert_eq!(
        count(&reopened, "SELECT COUNT(*) FROM _sqlx_migrations").await,
        3
    );
}
