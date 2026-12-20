//! Tests for `db::collection_files`.

use super::*;
use crate::codecs::collection::decode;
use crate::db::collections::{create_collection, create_folder, list, move_item, save_request};
use crate::db::test_pool;
use crate::error::ErrorCode;
use crate::models::collection::{ItemKind, MoveItemInput, SaveRequestInput};
use crate::models::request::{Auth, HttpMethod, KeyValue, RequestBody, RequestDraft};

const EXAMPLE: &str = include_str!("../../../fixtures/collections/example.banqeer.json");

fn draft(url: &str) -> RequestDraft {
    RequestDraft {
        method: HttpMethod::Post,
        url: url.to_owned(),
        params: vec![KeyValue {
            key: "q".into(),
            value: "{{term}}".into(),
            enabled: true,
        }],
        headers: vec![],
        body: RequestBody::Json {
            text: "{\"a\":1}".into(),
        },
        auth: Auth::Bearer {
            token: "{{token}}".into(),
        },
        description: None,
    }
}

async fn save(pool: &SqlitePool, collection: &str, folder: Option<&str>, name: &str) -> String {
    let input = SaveRequestInput {
        id: None,
        collection_id: collection.to_owned(),
        folder_id: folder.map(str::to_owned),
        name: name.to_owned(),
        draft: draft(&format!("https://example.com/{name}")),
    };
    save_request(pool, &input).await.unwrap().id
}

fn names(requests: &[FileRequest]) -> Vec<&str> {
    requests
        .iter()
        .map(|request| request.name.as_str())
        .collect()
}

#[tokio::test]
async fn exports_a_nested_collection_in_sort_order() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "API", Some("Docs")).await.unwrap();
    let users = create_folder(&pool, &collection.id, None, "Users")
        .await
        .unwrap();
    let admin = create_folder(&pool, &collection.id, Some(&users.id), "Admin")
        .await
        .unwrap();
    create_folder(&pool, &collection.id, None, "Empty")
        .await
        .unwrap();
    save(&pool, &collection.id, None, "first").await;
    let second = save(&pool, &collection.id, None, "second").await;
    save(&pool, &collection.id, Some(&users.id), "list").await;
    save(&pool, &collection.id, Some(&admin.id), "ban").await;
    // Move "second" before "first".
    move_item(
        &pool,
        &MoveItemInput {
            kind: ItemKind::Request,
            id: second,
            target_collection_id: collection.id.clone(),
            target_folder_id: None,
            index: 0,
        },
    )
    .await
    .unwrap();
    // Another collection's items are not exported.
    let other = create_collection(&pool, "Other", None).await.unwrap();
    save(&pool, &other.id, None, "elsewhere").await;

    let file = export_collection(&pool, &collection.id).await.unwrap();
    assert_eq!(file.name, "API");
    assert_eq!(file.description.as_deref(), Some("Docs"));
    assert_eq!(names(&file.requests), ["second", "first"]);
    assert_eq!(file.requests[1].request, draft("https://example.com/first"));
    assert_eq!(file.folders.len(), 2);
    assert_eq!(file.folders[0].name, "Users");
    assert_eq!(names(&file.folders[0].requests), ["list"]);
    assert_eq!(file.folders[0].folders[0].name, "Admin");
    assert_eq!(names(&file.folders[0].folders[0].requests), ["ban"]);
    assert_eq!(file.folders[1].name, "Empty");
    assert!(file.folders[1].folders.is_empty() && file.folders[1].requests.is_empty());
}

#[tokio::test]
async fn export_of_an_unknown_collection_is_not_found() {
    let pool = test_pool().await;
    let error = export_collection(&pool, "missing").await.unwrap_err();
    assert_eq!(error.code, ErrorCode::NotFound);
}

#[tokio::test]
async fn import_creates_a_new_collection_last_with_new_ids() {
    let pool = test_pool().await;
    create_collection(&pool, "Existing", None).await.unwrap();
    let file = decode(EXAMPLE.as_bytes()).unwrap();

    let tree = import_collection(&pool, &file).await.unwrap();
    assert_eq!(tree.name, "Example API");
    assert_eq!(tree.sort_order, 1);
    assert_eq!(tree.folders[0].name, "Users");
    assert_eq!(tree.folders[0].folders[0].name, "Admin");
    let root: Vec<&str> = tree.requests.iter().map(|r| r.name.as_str()).collect();
    assert_eq!(
        root,
        ["Health", "Login", "Echo text", "Upload file", "Options"]
    );
    let orders: Vec<i64> = tree.requests.iter().map(|r| r.sort_order).collect();
    assert_eq!(orders, [0, 1, 2, 3, 4]);

    // Importing the same file again gives a second, independent copy.
    let again = import_collection(&pool, &file).await.unwrap();
    assert_ne!(again.id, tree.id);
    assert_ne!(again.folders[0].id, tree.folders[0].id);
    assert_eq!(again.sort_order, 2);
    assert_eq!(list(&pool).await.unwrap().len(), 3);

    // Drafts are stored as in the file: export gives the file back.
    assert_eq!(export_collection(&pool, &tree.id).await.unwrap(), file);
}

#[tokio::test]
async fn export_then_import_gives_an_equal_collection() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "API", None).await.unwrap();
    let folder = create_folder(&pool, &collection.id, None, "F")
        .await
        .unwrap();
    save(&pool, &collection.id, Some(&folder.id), "inner").await;
    save(&pool, &collection.id, None, "outer").await;

    let exported = export_collection(&pool, &collection.id).await.unwrap();
    let imported = import_collection(&pool, &exported).await.unwrap();
    assert_eq!(
        export_collection(&pool, &imported.id).await.unwrap(),
        exported
    );
}

#[tokio::test]
async fn a_failing_import_writes_nothing() {
    let pool = test_pool().await;
    let mut file = decode(EXAMPLE.as_bytes()).unwrap();
    file.folders[0].folders[0].requests[0].name = "  ".into();

    let error = import_collection(&pool, &file).await.unwrap_err();
    assert_eq!(error.code, ErrorCode::Validation);
    assert!(list(&pool).await.unwrap().is_empty());
    let requests: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM requests")
        .fetch_one(&pool)
        .await
        .unwrap();
    let folders: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM folders")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!((requests, folders), (0, 0));
}

#[tokio::test]
async fn descriptions_and_examples_survive_export_and_import() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "API", Some("About the API"))
        .await
        .unwrap();
    let folder = create_folder(&pool, &collection.id, None, "Users")
        .await
        .unwrap();
    crate::db::collections::set_folder_description(&pool, &folder.id, Some("User endpoints"))
        .await
        .unwrap();
    let mut draft = draft("https://example.com/users");
    draft.description = Some("Lists users.".into());
    let request = save_request(
        &pool,
        &SaveRequestInput {
            id: None,
            collection_id: collection.id.clone(),
            folder_id: Some(folder.id.clone()),
            name: "List".into(),
            draft,
        },
    )
    .await
    .unwrap();
    crate::db::examples::create(
        &pool,
        &crate::models::example::ExampleInput {
            request_id: request.id.clone(),
            name: "200 OK".into(),
            status_code: 200,
            status_text: Some("OK".into()),
            headers: vec![],
            content_type: Some("application/json".into()),
            body: "[]".into(),
        },
    )
    .await
    .unwrap();

    let file = export_collection(&pool, &collection.id).await.unwrap();
    let users = &file.folders[0];
    assert_eq!(users.description.as_deref(), Some("User endpoints"));
    assert_eq!(
        users.requests[0].request.description.as_deref(),
        Some("Lists users.")
    );
    assert_eq!(users.requests[0].examples[0].name, "200 OK");

    let imported = import_collection(&pool, &file).await.unwrap();
    assert_eq!(
        imported.folders[0].description.as_deref(),
        Some("User endpoints")
    );
    let copy_id = &imported.folders[0].requests[0].id;
    let copy = crate::db::collections::get_request(&pool, copy_id)
        .await
        .unwrap();
    assert_eq!(copy.draft.description.as_deref(), Some("Lists users."));
    let examples = crate::db::examples::list(&pool, copy_id).await.unwrap();
    assert_eq!(examples.len(), 1);
    assert_eq!(examples[0].body, "[]");
    assert_eq!(export_collection(&pool, &imported.id).await.unwrap(), file);
}
