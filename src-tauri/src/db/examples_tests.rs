//! Tests for `db::examples`.

use super::*;
use crate::db::collections::{
    create_collection, create_folder, delete_request, duplicate_folder, duplicate_request,
    save_request,
};
use crate::db::test_pool;
use crate::models::collection::SaveRequestInput;
use crate::models::request::RequestDraft;

async fn saved_request(pool: &SqlitePool, folder: Option<&str>, collection: &str) -> String {
    save_request(
        pool,
        &SaveRequestInput {
            id: None,
            collection_id: collection.to_owned(),
            folder_id: folder.map(str::to_owned),
            name: "Get".into(),
            draft: RequestDraft::default(),
        },
    )
    .await
    .unwrap()
    .id
}

fn input(request_id: &str, name: &str) -> ExampleInput {
    ExampleInput {
        request_id: request_id.to_owned(),
        name: name.to_owned(),
        status_code: 200,
        status_text: Some("OK".into()),
        headers: vec![ResponseHeader {
            key: "content-type".into(),
            value: "application/json".into(),
        }],
        content_type: Some("application/json".into()),
        body: "{\"id\":1}".into(),
    }
}

#[tokio::test]
async fn creates_lists_renames_and_deletes() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "C", None).await.unwrap();
    let request = saved_request(&pool, None, &collection.id).await;

    let first = create(&pool, &input(&request, " 200 OK ")).await.unwrap();
    assert_eq!(first.name, "200 OK");
    assert_eq!(first.status_code, 200);
    assert_eq!(first.headers[0].key, "content-type");
    assert_eq!(first.sort_order, 0);
    let mut not_found = input(&request, "404");
    not_found.status_code = 404;
    let second = create(&pool, &not_found).await.unwrap();
    assert_eq!(second.sort_order, 1);
    assert_eq!(
        list(&pool, &request).await.unwrap(),
        [first.clone(), second.clone()]
    );

    let renamed = rename(&pool, &first.id, "Found").await.unwrap();
    assert_eq!(renamed.name, "Found");
    delete(&pool, &second.id).await.unwrap();
    assert_eq!(list(&pool, &request).await.unwrap(), [renamed]);
    assert!(list(&pool, "unknown").await.unwrap().is_empty());
}

#[tokio::test]
async fn refuses_bad_input() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "C", None).await.unwrap();
    let request = saved_request(&pool, None, &collection.id).await;

    assert_eq!(
        create(&pool, &input("missing", "x"))
            .await
            .unwrap_err()
            .code,
        ErrorCode::NotFound
    );
    assert_eq!(
        create(&pool, &input(&request, "  "))
            .await
            .unwrap_err()
            .code,
        ErrorCode::Validation
    );
    let mut large = input(&request, "Big");
    large.body = "x".repeat(MAX_EXAMPLE_BODY_BYTES + 1);
    let error = create(&pool, &large).await.unwrap_err();
    assert_eq!(error.code, ErrorCode::Validation);
    assert_eq!(error.details.as_ref().unwrap()["field"], "body");

    assert_eq!(
        rename(&pool, "missing", "x").await.unwrap_err().code,
        ErrorCode::NotFound
    );
    assert_eq!(
        delete(&pool, "missing").await.unwrap_err().code,
        ErrorCode::NotFound
    );
}

#[tokio::test]
async fn duplicates_copy_examples_and_deletes_remove_them() {
    let pool = test_pool().await;
    let collection = create_collection(&pool, "C", None).await.unwrap();
    let folder = create_folder(&pool, &collection.id, None, "F")
        .await
        .unwrap();
    let request = saved_request(&pool, Some(&folder.id), &collection.id).await;
    create(&pool, &input(&request, "200 OK")).await.unwrap();

    let copy = duplicate_request(&pool, &request).await.unwrap();
    let copied = list(&pool, &copy.id).await.unwrap();
    assert_eq!(copied.len(), 1);
    assert_eq!(copied[0].name, "200 OK");
    assert_eq!(copied[0].body, "{\"id\":1}");

    let folder_copy = duplicate_folder(&pool, &folder.id).await.unwrap();
    let inner = &folder_copy.requests[0].id;
    assert_eq!(list(&pool, inner).await.unwrap().len(), 1);

    delete_request(&pool, &request).await.unwrap();
    assert!(list(&pool, &request).await.unwrap().is_empty());
}
