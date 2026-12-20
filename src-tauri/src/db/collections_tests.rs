//! Tests for `db::collections`.

use sqlx::SqlitePool;

use super::*;
use crate::db::test_pool;
use crate::models::collection::MAX_DESCRIPTION_BYTES;
use crate::models::request::{Auth, KeyValue, RequestBody};

fn draft(url: &str) -> RequestDraft {
    RequestDraft {
        method: HttpMethod::Post,
        url: url.to_owned(),
        params: vec![KeyValue {
            key: "q".into(),
            value: "{{term}}".into(),
            enabled: true,
        }],
        headers: vec![KeyValue {
            key: "X-Trace".into(),
            value: "1".into(),
            enabled: false,
        }],
        body: RequestBody::Json {
            text: "{\"a\":1}".into(),
        },
        auth: Auth::Bearer {
            token: "{{token}}".into(),
        },
        description: None,
    }
}

fn save_input(
    id: Option<&str>,
    collection_id: &str,
    folder_id: Option<&str>,
    name: &str,
) -> SaveRequestInput {
    SaveRequestInput {
        id: id.map(str::to_owned),
        collection_id: collection_id.to_owned(),
        folder_id: folder_id.map(str::to_owned),
        name: name.to_owned(),
        draft: draft("https://example.com/items"),
    }
}

async fn new_request(
    pool: &SqlitePool,
    collection: &str,
    folder: Option<&str>,
    name: &str,
) -> SavedRequest {
    save_request(pool, &save_input(None, collection, folder, name))
        .await
        .unwrap()
}

fn move_input(
    kind: ItemKind,
    id: &str,
    collection: &str,
    folder: Option<&str>,
    index: u32,
) -> MoveItemInput {
    MoveItemInput {
        kind,
        id: id.to_owned(),
        target_collection_id: collection.to_owned(),
        target_folder_id: folder.map(str::to_owned),
        index,
    }
}

fn folder_names(folders: &[FolderNode]) -> Vec<&str> {
    folders.iter().map(|folder| folder.name.as_str()).collect()
}

fn request_names(requests: &[RequestSummary]) -> Vec<&str> {
    requests
        .iter()
        .map(|request| request.name.as_str())
        .collect()
}

fn orders(requests: &[RequestSummary]) -> Vec<i64> {
    requests.iter().map(|request| request.sort_order).collect()
}

async fn tree(pool: &SqlitePool, id: &str) -> CollectionTree {
    list(pool)
        .await
        .unwrap()
        .into_iter()
        .find(|tree| tree.id == id)
        .unwrap()
}

async fn count(pool: &SqlitePool, table: &str) -> i64 {
    let sql = match table {
        "collections" => "SELECT COUNT(*) FROM collections",
        "folders" => "SELECT COUNT(*) FROM folders",
        "requests" => "SELECT COUNT(*) FROM requests",
        "history_entries" => "SELECT COUNT(*) FROM history_entries",
        _ => unreachable!(),
    };
    sqlx::query_scalar(sql).fetch_one(pool).await.unwrap()
}

fn assert_code(result: Result<impl Sized, AppError>, code: ErrorCode, field: Option<&str>) {
    let Err(error) = result else {
        panic!("expected an error");
    };
    assert_eq!(error.code, code);
    let actual = error
        .details
        .as_ref()
        .and_then(|details| details.get("field"))
        .and_then(|value| value.as_str());
    assert_eq!(actual, field);
}

// --- collections -----------------------------------------------------------

#[tokio::test]
async fn collections_are_created_trimmed_and_placed_last() {
    let pool = test_pool().await;
    let first = create_collection(&pool, "  API  ", Some("  main  "))
        .await
        .unwrap();
    let second = create_collection(&pool, "Other", Some("   "))
        .await
        .unwrap();
    assert_eq!(first.name, "API");
    assert_eq!(first.description.as_deref(), Some("main"));
    assert_eq!(second.description, None);
    assert_eq!((first.sort_order, second.sort_order), (0, 1));

    let trees = list(&pool).await.unwrap();
    assert_eq!(
        trees
            .iter()
            .map(|tree| tree.name.as_str())
            .collect::<Vec<_>>(),
        vec!["API", "Other"]
    );
    assert!(trees[1].folders.is_empty() && trees[1].requests.is_empty());

    assert_code(
        create_collection(&pool, "  ", None).await,
        ErrorCode::Validation,
        Some("name"),
    );
    // Duplicate names are allowed.
    create_collection(&pool, "API", None).await.unwrap();
}

#[tokio::test]
async fn collections_are_updated_and_deleted() {
    let pool = test_pool().await;
    let created = create_collection(&pool, "A", Some("d")).await.unwrap();
    let updated = update_collection(&pool, &created.id, " B ", None)
        .await
        .unwrap();
    assert_eq!(updated.name, "B");
    assert_eq!(updated.description, None);
    assert_eq!(updated.created_at, created.created_at);

    assert_code(
        update_collection(&pool, &created.id, "", None).await,
        ErrorCode::Validation,
        Some("name"),
    );
    assert_code(
        update_collection(&pool, "missing", "X", None).await,
        ErrorCode::NotFound,
        None,
    );
    delete_collection(&pool, &created.id).await.unwrap();
    assert_code(
        delete_collection(&pool, &created.id).await,
        ErrorCode::NotFound,
        None,
    );
}

// --- folders ---------------------------------------------------------------

#[tokio::test]
async fn folders_nest_and_build_the_tree_in_order() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "C", None).await.unwrap();
    let top = create_folder(&pool, &collection.id, None, " Users ")
        .await
        .unwrap();
    let second = create_folder(&pool, &collection.id, None, "Orders")
        .await
        .unwrap();
    let nested = create_folder(&pool, &collection.id, Some(&top.id), "Admin")
        .await
        .unwrap();
    let deep = create_folder(&pool, &collection.id, Some(&nested.id), "Deep")
        .await
        .unwrap();
    assert_eq!(top.name, "Users");
    assert_eq!((top.sort_order, second.sort_order), (0, 1));
    assert_eq!(nested.sort_order, 0);
    assert_eq!(deep.parent_folder_id.as_deref(), Some(nested.id.as_str()));

    new_request(&pool, &collection.id, None, "Root").await;
    new_request(&pool, &collection.id, Some(&deep.id), "Leaf").await;

    let tree = tree(&pool, &collection.id).await;
    assert_eq!(folder_names(&tree.folders), vec!["Users", "Orders"]);
    assert_eq!(request_names(&tree.requests), vec!["Root"]);
    let admin = &tree.folders[0].folders[0];
    assert_eq!(admin.name, "Admin");
    assert_eq!(request_names(&admin.folders[0].requests), vec!["Leaf"]);
    assert_eq!(admin.folders[0].requests[0].method, HttpMethod::Post);
}

#[tokio::test]
async fn folder_errors() {
    let pool = test_pool().await;
    let a = create_collection(&pool, "A", None).await.unwrap();
    let b = create_collection(&pool, "B", None).await.unwrap();
    let in_b = create_folder(&pool, &b.id, None, "F").await.unwrap();

    assert_code(
        create_folder(&pool, "missing", None, "F").await,
        ErrorCode::NotFound,
        None,
    );
    assert_code(
        create_folder(&pool, &a.id, Some(&in_b.id), "F").await,
        ErrorCode::Validation,
        Some("parentFolderId"),
    );
    assert_code(
        create_folder(&pool, &a.id, None, " ").await,
        ErrorCode::Validation,
        Some("name"),
    );
    let renamed = update_folder(&pool, &in_b.id, " G ").await.unwrap();
    assert_eq!(renamed.name, "G");
    assert_code(
        update_folder(&pool, "missing", "G").await,
        ErrorCode::NotFound,
        None,
    );
    assert_code(
        delete_folder(&pool, "missing").await,
        ErrorCode::NotFound,
        None,
    );
}

// --- requests --------------------------------------------------------------

#[tokio::test]
async fn requests_round_trip_and_update_in_place() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "C", None).await.unwrap();
    let folder = create_folder(&pool, &collection.id, None, "F")
        .await
        .unwrap();
    let created = new_request(&pool, &collection.id, Some(&folder.id), " Get ").await;
    let second = new_request(&pool, &collection.id, Some(&folder.id), "Second").await;
    assert_eq!(created.name, "Get");
    assert_eq!((created.sort_order, second.sort_order), (0, 1));
    assert_eq!(created.draft, draft("https://example.com/items"));
    assert_eq!(get_request(&pool, &created.id).await.unwrap(), created);

    let mut input = save_input(
        Some(&created.id),
        &collection.id,
        Some(&folder.id),
        "Renamed",
    );
    input.draft.method = HttpMethod::Delete;
    input.draft.auth = Auth::None {};
    input.draft.body = RequestBody::None {};
    let updated = save_request(&pool, &input).await.unwrap();
    assert_eq!(updated.id, created.id);
    assert_eq!(updated.name, "Renamed");
    assert_eq!(updated.sort_order, 0);
    assert_eq!(updated.created_at, created.created_at);
    assert_eq!(updated.draft, input.draft);
    assert_eq!(get_request(&pool, &created.id).await.unwrap(), updated);
    assert_eq!(count(&pool, "requests").await, 2);
}

#[tokio::test]
async fn request_save_errors_and_never_moves() {
    let pool = test_pool().await;
    let a = create_collection(&pool, "A", None).await.unwrap();
    let b = create_collection(&pool, "B", None).await.unwrap();
    let in_b = create_folder(&pool, &b.id, None, "F").await.unwrap();
    let in_a = create_folder(&pool, &a.id, None, "F").await.unwrap();
    let request = new_request(&pool, &a.id, None, "R").await;

    assert_code(
        save_request(&pool, &save_input(None, "missing", None, "R")).await,
        ErrorCode::NotFound,
        None,
    );
    assert_code(
        save_request(&pool, &save_input(None, &a.id, Some(&in_b.id), "R")).await,
        ErrorCode::Validation,
        Some("folderId"),
    );
    assert_code(
        save_request(&pool, &save_input(None, &a.id, None, "  ")).await,
        ErrorCode::Validation,
        Some("name"),
    );
    assert_code(
        save_request(&pool, &save_input(Some("missing"), &a.id, None, "R")).await,
        ErrorCode::NotFound,
        None,
    );
    assert_code(
        save_request(&pool, &save_input(Some(&request.id), &b.id, None, "R")).await,
        ErrorCode::Validation,
        Some("collectionId"),
    );
    assert_code(
        save_request(
            &pool,
            &save_input(Some(&request.id), &a.id, Some(&in_a.id), "R"),
        )
        .await,
        ErrorCode::Validation,
        Some("folderId"),
    );
    assert_eq!(get_request(&pool, &request.id).await.unwrap(), request);
    assert_code(
        get_request(&pool, "missing").await,
        ErrorCode::NotFound,
        None,
    );
}

#[tokio::test]
async fn corrupt_draft_column_is_a_database_error() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "C", None).await.unwrap();
    let request = new_request(&pool, &collection.id, None, "R").await;
    sqlx::query("UPDATE requests SET body_json = '{' WHERE id = ?")
        .bind(&request.id)
        .execute(&pool)
        .await
        .unwrap();
    assert_code(
        get_request(&pool, &request.id).await,
        ErrorCode::Database,
        None,
    );
    // The tree does not read the draft columns.
    assert_eq!(tree(&pool, &collection.id).await.requests.len(), 1);
}

#[tokio::test]
async fn deletes_cascade_and_history_keeps_its_rows() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "C", None).await.unwrap();
    let folder = create_folder(&pool, &collection.id, None, "F")
        .await
        .unwrap();
    let child = create_folder(&pool, &collection.id, Some(&folder.id), "G")
        .await
        .unwrap();
    let request = new_request(&pool, &collection.id, Some(&child.id), "R").await;
    let root = new_request(&pool, &collection.id, None, "Root").await;
    sqlx::query(concat!(
        "INSERT INTO history_entries (id, request_id, request_snapshot_json, method, url, ",
        "created_at) VALUES ('h1', ?, '{}', 'GET', 'u', 't')"
    ))
    .bind(&request.id)
    .execute(&pool)
    .await
    .unwrap();

    delete_folder(&pool, &folder.id).await.unwrap();
    assert_eq!(count(&pool, "folders").await, 0);
    assert_eq!(count(&pool, "requests").await, 1);
    let linked: Option<String> =
        sqlx::query_scalar("SELECT request_id FROM history_entries WHERE id = 'h1'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(linked, None);

    delete_request(&pool, &root.id).await.unwrap();
    assert_code(
        delete_request(&pool, &root.id).await,
        ErrorCode::NotFound,
        None,
    );

    create_folder(&pool, &collection.id, None, "F2")
        .await
        .unwrap();
    new_request(&pool, &collection.id, None, "R2").await;
    delete_collection(&pool, &collection.id).await.unwrap();
    assert_eq!(count(&pool, "folders").await, 0);
    assert_eq!(count(&pool, "requests").await, 0);
    assert_eq!(count(&pool, "history_entries").await, 1);
}

// --- duplicates ------------------------------------------------------------

#[tokio::test]
async fn request_duplicate_goes_right_after_the_original() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "C", None).await.unwrap();
    let first = new_request(&pool, &collection.id, None, "A").await;
    new_request(&pool, &collection.id, None, "B").await;

    let copy = duplicate_request(&pool, &first.id).await.unwrap();
    assert_ne!(copy.id, first.id);
    assert_eq!(copy.name, "A Copy");
    assert_eq!(copy.draft, first.draft);
    assert_eq!(copy.sort_order, 1);

    let tree = tree(&pool, &collection.id).await;
    assert_eq!(request_names(&tree.requests), vec!["A", "A Copy", "B"]);
    assert_eq!(orders(&tree.requests), vec![0, 1, 2]);
    assert_eq!(get_request(&pool, &first.id).await.unwrap(), first);
    assert_code(
        duplicate_request(&pool, "missing").await,
        ErrorCode::NotFound,
        None,
    );
}

#[tokio::test]
async fn folder_duplicate_is_a_deep_copy() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "C", None).await.unwrap();
    let folder = create_folder(&pool, &collection.id, None, "F")
        .await
        .unwrap();
    create_folder(&pool, &collection.id, None, "After")
        .await
        .unwrap();
    let child = create_folder(&pool, &collection.id, Some(&folder.id), "Child")
        .await
        .unwrap();
    let inner = new_request(&pool, &collection.id, Some(&child.id), "Inner").await;
    new_request(&pool, &collection.id, Some(&folder.id), "One").await;
    new_request(&pool, &collection.id, Some(&folder.id), "Two").await;

    let copy = duplicate_folder(&pool, &folder.id).await.unwrap();
    assert_eq!(copy.name, "F Copy");
    assert_eq!(copy.sort_order, 1);
    assert_eq!(request_names(&copy.requests), vec!["One", "Two"]);
    assert_eq!(folder_names(&copy.folders), vec!["Child"]);
    assert_ne!(copy.folders[0].id, child.id);
    let inner_copy = &copy.folders[0].requests[0];
    assert_eq!(inner_copy.name, "Inner");
    assert_ne!(inner_copy.id, inner.id);
    assert_eq!(
        get_request(&pool, &inner_copy.id).await.unwrap().draft,
        inner.draft
    );

    let tree = tree(&pool, &collection.id).await;
    assert_eq!(folder_names(&tree.folders), vec!["F", "F Copy", "After"]);
    assert_eq!(tree.folders[0].id, folder.id);
    assert_eq!(tree.folders[0].folders[0].id, child.id);
    assert_eq!(tree.folders[1], copy);
    assert_eq!(request_names(&tree.folders[0].requests), vec!["One", "Two"]);
    assert_eq!(count(&pool, "requests").await, 6);
    assert_code(
        duplicate_folder(&pool, "missing").await,
        ErrorCode::NotFound,
        None,
    );
}

#[tokio::test]
async fn collection_duplicate_is_a_deep_copy() {
    let pool = test_pool().await;
    let original = create_collection(&pool, "C", Some("d")).await.unwrap();
    let last = create_collection(&pool, "Last", None).await.unwrap();
    let folder = create_folder(&pool, &original.id, None, "F").await.unwrap();
    let nested = create_folder(&pool, &original.id, Some(&folder.id), "G")
        .await
        .unwrap();
    new_request(&pool, &original.id, None, "Root").await;
    new_request(&pool, &original.id, Some(&nested.id), "Deep").await;

    let copy = duplicate_collection(&pool, &original.id).await.unwrap();
    assert_eq!(copy.name, "C Copy");
    assert_eq!(copy.description.as_deref(), Some("d"));
    assert_eq!(copy.sort_order, 1);
    assert_eq!(request_names(&copy.requests), vec!["Root"]);
    assert_eq!(folder_names(&copy.folders), vec!["F"]);
    assert_eq!(folder_names(&copy.folders[0].folders), vec!["G"]);
    assert_eq!(
        request_names(&copy.folders[0].folders[0].requests),
        vec!["Deep"]
    );
    assert_eq!(copy.folders[0].collection_id, copy.id);
    assert_ne!(copy.folders[0].id, folder.id);

    let trees = list(&pool).await.unwrap();
    assert_eq!(
        trees
            .iter()
            .map(|tree| tree.name.as_str())
            .collect::<Vec<_>>(),
        vec!["C", "C Copy", "Last"]
    );
    assert_eq!(trees[2].id, last.id);
    assert_eq!(trees[1], copy);
    let original_tree = &trees[0];
    assert_eq!(original_tree.folders[0].id, folder.id);
    assert_eq!(count(&pool, "folders").await, 4);
    assert_eq!(count(&pool, "requests").await, 4);
    assert_code(
        duplicate_collection(&pool, "missing").await,
        ErrorCode::NotFound,
        None,
    );
}

// --- move ------------------------------------------------------------------

#[tokio::test]
async fn move_reorders_within_a_list_and_clamps_the_index() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "C", None).await.unwrap();
    let a = new_request(&pool, &collection.id, None, "A").await;
    new_request(&pool, &collection.id, None, "B").await;
    let c = new_request(&pool, &collection.id, None, "C").await;

    move_item(
        &pool,
        &move_input(ItemKind::Request, &c.id, &collection.id, None, 0),
    )
    .await
    .unwrap();
    let names = request_names(&tree(&pool, &collection.id).await.requests)
        .into_iter()
        .map(str::to_owned)
        .collect::<Vec<_>>();
    assert_eq!(names, vec!["C", "A", "B"]);

    move_item(
        &pool,
        &move_input(ItemKind::Request, &a.id, &collection.id, None, 99),
    )
    .await
    .unwrap();
    let tree = tree(&pool, &collection.id).await;
    assert_eq!(request_names(&tree.requests), vec!["C", "B", "A"]);
    assert_eq!(orders(&tree.requests), vec![0, 1, 2]);
}

#[tokio::test]
async fn move_request_between_folders_and_collections() {
    let pool = test_pool().await;
    let a = create_collection(&pool, "A", None).await.unwrap();
    let b = create_collection(&pool, "B", None).await.unwrap();
    let folder = create_folder(&pool, &a.id, None, "F").await.unwrap();
    let one = new_request(&pool, &a.id, None, "One").await;
    new_request(&pool, &a.id, None, "Two").await;
    new_request(&pool, &a.id, Some(&folder.id), "In").await;

    move_item(
        &pool,
        &move_input(ItemKind::Request, &one.id, &a.id, Some(&folder.id), 0),
    )
    .await
    .unwrap();
    let tree_a = tree(&pool, &a.id).await;
    assert_eq!(request_names(&tree_a.requests), vec!["Two"]);
    assert_eq!(orders(&tree_a.requests), vec![0]);
    assert_eq!(
        request_names(&tree_a.folders[0].requests),
        vec!["One", "In"]
    );
    assert_eq!(orders(&tree_a.folders[0].requests), vec![0, 1]);

    move_item(
        &pool,
        &move_input(ItemKind::Request, &one.id, &b.id, None, 0),
    )
    .await
    .unwrap();
    let moved = get_request(&pool, &one.id).await.unwrap();
    assert_eq!(moved.collection_id, b.id);
    assert_eq!(moved.folder_id, None);
    assert_eq!(moved.draft, one.draft);
    assert_eq!(
        request_names(&tree(&pool, &a.id).await.folders[0].requests),
        vec!["In"]
    );
}

#[tokio::test]
async fn move_folder_to_another_collection_moves_its_subtree() {
    let pool = test_pool().await;
    let a = create_collection(&pool, "A", None).await.unwrap();
    let b = create_collection(&pool, "B", None).await.unwrap();
    let target = create_folder(&pool, &b.id, None, "Target").await.unwrap();
    let folder = create_folder(&pool, &a.id, None, "F").await.unwrap();
    create_folder(&pool, &a.id, None, "Stay").await.unwrap();
    let child = create_folder(&pool, &a.id, Some(&folder.id), "G")
        .await
        .unwrap();
    let deep = new_request(&pool, &a.id, Some(&child.id), "Deep").await;
    new_request(&pool, &a.id, Some(&folder.id), "Top").await;

    move_item(
        &pool,
        &move_input(ItemKind::Folder, &folder.id, &b.id, Some(&target.id), 0),
    )
    .await
    .unwrap();

    let tree_a = tree(&pool, &a.id).await;
    assert_eq!(folder_names(&tree_a.folders), vec!["Stay"]);
    assert_eq!(tree_a.folders[0].sort_order, 0);
    let tree_b = tree(&pool, &b.id).await;
    let moved = &tree_b.folders[0].folders[0];
    assert_eq!(moved.name, "F");
    assert_eq!(moved.collection_id, b.id);
    assert_eq!(moved.folders[0].collection_id, b.id);
    assert_eq!(request_names(&moved.requests), vec!["Top"]);
    assert_eq!(
        get_request(&pool, &deep.id).await.unwrap().collection_id,
        b.id
    );
    let left_in_a: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM requests WHERE collection_id = ?")
            .bind(&a.id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(left_in_a, 0);

    // Back to the root of A.
    move_item(
        &pool,
        &move_input(ItemKind::Folder, &folder.id, &a.id, None, 0),
    )
    .await
    .unwrap();
    let tree_a = tree(&pool, &a.id).await;
    assert_eq!(folder_names(&tree_a.folders), vec!["F", "Stay"]);
    assert_eq!(
        get_request(&pool, &deep.id).await.unwrap().collection_id,
        a.id
    );
}

#[tokio::test]
async fn move_rejects_cycles_and_bad_targets_without_changes() {
    let pool = test_pool().await;
    let a = create_collection(&pool, "A", None).await.unwrap();
    let b = create_collection(&pool, "B", None).await.unwrap();
    let folder = create_folder(&pool, &a.id, None, "F").await.unwrap();
    let child = create_folder(&pool, &a.id, Some(&folder.id), "G")
        .await
        .unwrap();
    let grandchild = create_folder(&pool, &a.id, Some(&child.id), "H")
        .await
        .unwrap();
    let in_b = create_folder(&pool, &b.id, None, "B1").await.unwrap();
    let request = new_request(&pool, &a.id, None, "R").await;
    let before = list(&pool).await.unwrap();

    for target in [&folder.id, &child.id, &grandchild.id] {
        assert_code(
            move_item(
                &pool,
                &move_input(ItemKind::Folder, &folder.id, &a.id, Some(target), 0),
            )
            .await,
            ErrorCode::Validation,
            Some("targetFolderId"),
        );
    }
    assert_code(
        move_item(
            &pool,
            &move_input(ItemKind::Request, &request.id, &a.id, Some(&in_b.id), 0),
        )
        .await,
        ErrorCode::Validation,
        Some("targetFolderId"),
    );
    assert_code(
        move_item(
            &pool,
            &move_input(ItemKind::Request, &request.id, "missing", None, 0),
        )
        .await,
        ErrorCode::NotFound,
        None,
    );
    assert_code(
        move_item(
            &pool,
            &move_input(ItemKind::Request, "missing", &a.id, None, 0),
        )
        .await,
        ErrorCode::NotFound,
        None,
    );
    assert_code(
        move_item(
            &pool,
            &move_input(ItemKind::Folder, "missing", &a.id, None, 0),
        )
        .await,
        ErrorCode::NotFound,
        None,
    );
    assert_eq!(list(&pool).await.unwrap(), before);

    // Moving a sub-folder up to the root is fine.
    move_item(
        &pool,
        &move_input(ItemKind::Folder, &grandchild.id, &a.id, None, 5),
    )
    .await
    .unwrap();
    assert_eq!(
        folder_names(&tree(&pool, &a.id).await.folders),
        vec!["F", "H"]
    );
}

// ---------------------------------------------------------------------------
// Descriptions (ADR-0020)
// ---------------------------------------------------------------------------

#[tokio::test]
async fn request_descriptions_are_saved_normalized_and_copied() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "C", None).await.unwrap();
    let mut input = save_input(None, &collection.id, None, "Get");
    input.draft.description = Some("  # Get items\n\nReturns items.  ".into());
    let saved = save_request(&pool, &input).await.unwrap();
    assert_eq!(
        saved.draft.description.as_deref(),
        Some("# Get items\n\nReturns items.")
    );
    assert_eq!(get_request(&pool, &saved.id).await.unwrap(), saved);

    let copy = duplicate_request(&pool, &saved.id).await.unwrap();
    assert_eq!(copy.draft.description, saved.draft.description);

    input.id = Some(saved.id.clone());
    input.draft.description = Some("   ".into());
    let cleared = save_request(&pool, &input).await.unwrap();
    assert_eq!(cleared.draft.description, None);

    input.draft.description = Some("x".repeat(MAX_DESCRIPTION_BYTES + 1));
    let error = save_request(&pool, &input).await.unwrap_err();
    assert_eq!(error.code, ErrorCode::Validation);
    assert_eq!(
        error.details.as_ref().unwrap()["field"],
        "draft.description"
    );
}

#[tokio::test]
async fn folder_descriptions_are_set_cleared_and_copied() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "C", None).await.unwrap();
    let folder = create_folder(&pool, &collection.id, None, "F")
        .await
        .unwrap();
    assert_eq!(folder.description, None);

    let described = set_folder_description(&pool, &folder.id, Some(" Users \n"))
        .await
        .unwrap();
    assert_eq!(described.description.as_deref(), Some("Users"));
    // Renaming keeps the description.
    let renamed = update_folder(&pool, &folder.id, "G").await.unwrap();
    assert_eq!(renamed.description.as_deref(), Some("Users"));
    let in_tree = tree(&pool, &collection.id).await;
    assert_eq!(in_tree.folders[0].description.as_deref(), Some("Users"));

    let copy = duplicate_folder(&pool, &folder.id).await.unwrap();
    assert_eq!(copy.description.as_deref(), Some("Users"));

    let cleared = set_folder_description(&pool, &folder.id, None)
        .await
        .unwrap();
    assert_eq!(cleared.description, None);

    let error = set_folder_description(&pool, "missing", Some("x"))
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::NotFound);
    let long = "x".repeat(MAX_DESCRIPTION_BYTES + 1);
    let error = set_folder_description(&pool, &folder.id, Some(&long))
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Validation);
}

#[tokio::test]
async fn collection_descriptions_have_a_length_limit() {
    let pool = test_pool().await;
    let long = "x".repeat(MAX_DESCRIPTION_BYTES + 1);
    let error = create_collection(&pool, "C", Some(&long))
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Validation);
    let collection = create_collection(&pool, "C", Some("About")).await.unwrap();
    let error = update_collection(&pool, &collection.id, "C", Some(&long))
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Validation);
}
