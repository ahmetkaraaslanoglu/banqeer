//! End-to-end tests of `http::execute` against a local mock server.

use std::path::Path;
use std::time::Duration;

use serde_json::Value;
use uuid::Uuid;
use wiremock::matchers::{body_string, header, method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;
use crate::error::ErrorCode;
use crate::http::body_store::reset_responses_dir;
use crate::models::environment::{Environment, EnvironmentVariable};
use crate::models::http::ResponseBody;
use crate::models::request::{
    ApiKeyLocation, Auth, HttpMethod, KeyValue, MultipartPart, RequestBody, RequestDraft,
};
use crate::models::settings::HttpSettings;

async fn test_state() -> (tempfile::TempDir, AppState) {
    let cache = tempfile::tempdir().unwrap();
    let dir = reset_responses_dir(cache.path()).unwrap();
    let state = AppState::from_pool(db::test_pool().await, dir)
        .await
        .unwrap();
    (cache, state)
}

async fn with_settings(state: &AppState, change: impl FnOnce(&mut HttpSettings)) {
    let mut settings = state.http.settings().unwrap();
    change(&mut settings);
    state.update_http_settings(settings).await.unwrap();
}

fn kv(key: &str, value: &str) -> KeyValue {
    KeyValue {
        key: key.to_owned(),
        value: value.to_owned(),
        enabled: true,
    }
}

fn get(url: impl Into<String>) -> RequestDraft {
    RequestDraft {
        url: url.into(),
        ..RequestDraft::default()
    }
}

fn input(request: RequestDraft) -> ExecuteInput {
    ExecuteInput {
        execution_id: Uuid::now_v7().to_string(),
        request,
        environment_id: None,
        request_id: None,
    }
}

fn files_in(dir: &Path) -> usize {
    std::fs::read_dir(dir).unwrap().count()
}

fn network_kind(error: &AppError) -> String {
    assert_eq!(error.code, ErrorCode::Network, "{error:?}");
    error.details.as_ref().unwrap()["kind"]
        .as_str()
        .unwrap()
        .to_owned()
}

fn text_of(body: &ResponseBody) -> (&str, bool) {
    match body {
        ResponseBody::Text { text, truncated } => (text, *truncated),
        ResponseBody::Binary {} => panic!("expected a text body"),
    }
}

#[tokio::test]
async fn returns_status_headers_and_text_body() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/users"))
        .respond_with(
            ResponseTemplate::new(201)
                .append_header("Set-Cookie", "a=1")
                .append_header("Set-Cookie", "b=2")
                .set_body_raw("{\"ok\":true}", "application/json"),
        )
        .mount(&server)
        .await;
    let (_cache, state) = test_state().await;
    let request = input(get(format!("{}/users", server.uri())));
    let id = request.execution_id.clone();

    let response = execute(&state, request).await.unwrap();

    assert_eq!(response.execution_id, id);
    assert_eq!(response.status, 201);
    assert_eq!(response.status_text, "Created");
    assert_eq!(response.content_type.as_deref(), Some("application/json"));
    assert_eq!(text_of(&response.body), ("{\"ok\":true}", false));
    assert_eq!(response.size_bytes, 11);
    assert!(response.unresolved_variables.is_empty());
    assert!(!response.tls_verification_disabled);
    let entry = db::history::get(&state.db(), response.history_entry_id.as_deref().unwrap())
        .await
        .unwrap();
    assert_eq!(entry.status_code, Some(201));
    assert_eq!(entry.response_body.as_deref(), Some("{\"ok\":true}"));
    let cookies: Vec<&str> = response
        .headers
        .iter()
        .filter(|header| header.key == "set-cookie")
        .map(|header| header.value.as_str())
        .collect();
    assert_eq!(cookies, ["a=1", "b=2"]);

    let stored = state
        .body_store
        .get(&Uuid::parse_str(&id).unwrap())
        .unwrap();
    assert_eq!(std::fs::read_to_string(stored).unwrap(), "{\"ok\":true}");
    assert!(state.executions.is_empty());
}

#[tokio::test]
async fn resolves_variables_from_the_environment() {
    let server = MockServer::start().await;
    Mock::given(path("/v1/items"))
        .and(query_param("q", "secret value"))
        .and(header("x-token", "s3cret"))
        .respond_with(ResponseTemplate::new(200))
        .expect(1)
        .mount(&server)
        .await;
    let (_cache, state) = test_state().await;
    let environment = db::environments::save(
        &state.db(),
        &Environment {
            id: None,
            group_id: None,
            name: "Dev".into(),
            is_active: true,
            variables: vec![
                EnvironmentVariable {
                    id: None,
                    key: "base".into(),
                    value: server.uri(),
                    is_secret: false,
                    enabled: true,
                },
                EnvironmentVariable {
                    id: None,
                    key: "token".into(),
                    value: "s3cret".into(),
                    is_secret: true,
                    enabled: true,
                },
            ],
        },
    )
    .await
    .unwrap();

    let mut request = get("{{base}}/v1/items");
    request.params = vec![kv("q", "secret value"), kv("other", "{{missing}}")];
    request.headers = vec![kv("X-Token", "{{token}}"), kv("X-Other", "{{ nope }}")];
    let mut input = input(request);
    input.environment_id = environment.id.clone();

    let response = execute(&state, input).await.unwrap();
    assert_eq!(response.status, 200);
    assert_eq!(response.unresolved_variables, ["missing", "nope"]);
}

#[tokio::test]
async fn rejects_invalid_input_before_sending() {
    let (cache, state) = test_state().await;

    let mut bad_id = input(get("http://127.0.0.1:1/"));
    bad_id.execution_id = "../../etc/passwd".into();
    let error = execute(&state, bad_id).await.unwrap_err();
    assert_eq!(error.details.unwrap()["field"], "executionId");

    let mut unknown_env = input(get("http://127.0.0.1:1/"));
    unknown_env.environment_id = Some("missing".into());
    assert_eq!(
        execute(&state, unknown_env).await.unwrap_err().code,
        ErrorCode::NotFound
    );

    let error = execute(&state, input(get("example.com")))
        .await
        .unwrap_err();
    assert_eq!(error.details.unwrap()["field"], "url");

    assert!(state.executions.is_empty());
    assert_eq!(files_in(&cache.path().join("responses")), 0);
}

#[tokio::test]
async fn sends_query_headers_auth_and_json_body() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/a"))
        .and(query_param("p", "a b"))
        .and(query_param("api_key", "k"))
        .and(header("content-type", "application/json"))
        .and(header("x-one", "1"))
        .and(body_string("{\"x\":1}"))
        .respond_with(ResponseTemplate::new(204))
        .expect(1)
        .mount(&server)
        .await;
    let (_cache, state) = test_state().await;
    let mut request = get(format!("{}/a", server.uri()));
    request.method = HttpMethod::Post;
    request.params = vec![kv("p", "a b")];
    request.headers = vec![kv("X-One", "1")];
    request.body = RequestBody::Json {
        text: "{\"x\":1}".into(),
    };
    request.auth = Auth::ApiKey {
        key: "api_key".into(),
        value: "k".into(),
        location: ApiKeyLocation::Query,
    };

    let response = execute(&state, input(request)).await.unwrap();
    assert_eq!(response.status, 204);
    assert_eq!(text_of(&response.body), ("", false));
    assert_eq!(response.size_bytes, 0);
}

#[tokio::test]
async fn sends_basic_auth_and_form_body() {
    let server = MockServer::start().await;
    Mock::given(header("authorization", "Basic dTpw"))
        .and(header("content-type", "application/x-www-form-urlencoded"))
        .and(body_string("a=1+2&b=%C3%A7"))
        .respond_with(ResponseTemplate::new(200))
        .expect(1)
        .mount(&server)
        .await;
    let (_cache, state) = test_state().await;
    let mut request = get(server.uri());
    request.method = HttpMethod::Put;
    request.auth = Auth::Basic {
        username: "u".into(),
        password: "p".into(),
    };
    request.body = RequestBody::FormUrlEncoded {
        fields: vec![kv("a", "1 2"), kv("b", "ç")],
    };
    assert_eq!(execute(&state, input(request)).await.unwrap().status, 200);
}

#[tokio::test]
async fn sends_multipart_and_binary_files() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(200))
        .mount(&server)
        .await;
    let (cache, state) = test_state().await;
    let file = cache.path().join("report.txt");
    std::fs::write(&file, "file-contents").unwrap();
    let file_path = file.to_string_lossy().into_owned();

    let mut multipart = get(server.uri());
    multipart.method = HttpMethod::Post;
    multipart.body = RequestBody::Multipart {
        parts: vec![
            MultipartPart::Text {
                key: "title".into(),
                value: "Report".into(),
                enabled: true,
            },
            MultipartPart::File {
                key: "upload".into(),
                file_path: file_path.clone(),
                enabled: true,
            },
        ],
    };
    execute(&state, input(multipart)).await.unwrap();

    let mut binary = get(server.uri());
    binary.method = HttpMethod::Post;
    binary.body = RequestBody::Binary {
        file_path: Some(file_path),
    };
    execute(&state, input(binary)).await.unwrap();

    let received = server.received_requests().await.unwrap();
    let multipart_body = String::from_utf8_lossy(&received[0].body).into_owned();
    assert!(multipart_body.contains("name=\"title\""));
    assert!(multipart_body.contains("Report"));
    assert!(multipart_body.contains("filename=\"report.txt\""));
    assert!(multipart_body.contains("file-contents"));
    let content_type = received[0].headers.get("content-type").unwrap();
    assert!(
        content_type
            .to_str()
            .unwrap()
            .starts_with("multipart/form-data; boundary=")
    );

    assert_eq!(received[1].body, b"file-contents");
    assert_eq!(
        received[1].headers.get("content-type").unwrap(),
        "application/octet-stream"
    );
}

#[tokio::test]
async fn head_requests_have_no_body() {
    let server = MockServer::start().await;
    Mock::given(method("HEAD"))
        .respond_with(ResponseTemplate::new(200).insert_header("Content-Type", "text/plain"))
        .mount(&server)
        .await;
    let (_cache, state) = test_state().await;
    let mut request = get(server.uri());
    request.method = HttpMethod::Head;
    let response = execute(&state, input(request)).await.unwrap();
    assert_eq!(response.size_bytes, 0);
    assert_eq!(text_of(&response.body), ("", false));
}

#[tokio::test]
async fn binary_bodies_are_stored_but_not_inline() {
    let bytes: Vec<u8> = (0..=255u8).cycle().take(5000).collect();
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_body_raw(bytes.clone(), "image/png"))
        .mount(&server)
        .await;
    let (_cache, state) = test_state().await;
    let request = input(get(server.uri()));
    let id = Uuid::parse_str(&request.execution_id).unwrap();

    let response = execute(&state, request).await.unwrap();
    assert_eq!(response.body, ResponseBody::Binary {});
    assert_eq!(response.size_bytes, 5000);
    assert_eq!(
        std::fs::read(state.body_store.get(&id).unwrap()).unwrap(),
        bytes
    );
}

#[tokio::test]
async fn large_text_is_truncated_at_two_mebibytes() {
    let mut body = "a".repeat(response::PREVIEW_LIMIT - 1);
    body.push('ç'); // two bytes across the 2 MiB cut
    body.push_str("tail");
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_body_raw(body.clone(), "text/plain"))
        .mount(&server)
        .await;
    let (_cache, state) = test_state().await;

    let response = execute(&state, input(get(server.uri()))).await.unwrap();
    let (text, truncated) = text_of(&response.body);
    assert!(truncated);
    assert_eq!(text.len(), response::PREVIEW_LIMIT - 1);
    assert_eq!(response.size_bytes, body.len() as u64);
}

#[tokio::test]
async fn bodies_over_the_limit_fail_and_leave_no_file() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_body_raw(vec![b'x'; 4096], "text/plain"))
        .mount(&server)
        .await;
    let (cache, state) = test_state().await;

    let error = execute_with_limit(&state, input(get(server.uri())), 1000)
        .await
        .unwrap_err();
    assert_eq!(network_kind(&error), "bodyTooLarge");
    assert_eq!(files_in(&cache.path().join("responses")), 0);
    assert!(state.executions.is_empty());
}

#[tokio::test]
async fn timeout_setting_applies_per_request() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_delay(Duration::from_secs(5)))
        .mount(&server)
        .await;
    let (_cache, state) = test_state().await;
    with_settings(&state, |settings| settings.timeout_ms = 200).await;

    let error = execute(&state, input(get(server.uri()))).await.unwrap_err();
    assert_eq!(network_kind(&error), "timeout");
}

#[tokio::test]
async fn refused_connections_are_connect_errors_without_urls() {
    let port = {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    };
    let (_cache, state) = test_state().await;
    let url = format!("http://127.0.0.1:{port}/secret-path?token=abc");

    let error = execute(&state, input(get(url))).await.unwrap_err();
    assert_eq!(network_kind(&error), "connect");
    let json = serde_json::to_string(&error).unwrap();
    assert!(!json.contains("secret-path") && !json.contains("127.0.0.1"));
}

#[tokio::test]
async fn unknown_hosts_are_dns_errors() {
    let (_cache, state) = test_state().await;
    let error = execute(&state, input(get("http://banqeer-test.invalid/")))
        .await
        .unwrap_err();
    assert_eq!(network_kind(&error), "dns");
}

#[tokio::test]
async fn redirects_follow_the_settings() {
    let server = MockServer::start().await;
    Mock::given(path("/start"))
        .respond_with(ResponseTemplate::new(302).insert_header("Location", "/end"))
        .mount(&server)
        .await;
    Mock::given(path("/end"))
        .respond_with(ResponseTemplate::new(200))
        .mount(&server)
        .await;
    Mock::given(path("/loop"))
        .respond_with(ResponseTemplate::new(302).insert_header("Location", "/loop"))
        .mount(&server)
        .await;
    let (_cache, state) = test_state().await;
    let start = format!("{}/start", server.uri());

    assert_eq!(
        execute(&state, input(get(&start))).await.unwrap().status,
        200
    );
    let error = execute(&state, input(get(format!("{}/loop", server.uri()))))
        .await
        .unwrap_err();
    assert_eq!(network_kind(&error), "tooManyRedirects");

    with_settings(&state, |settings| settings.follow_redirects = false).await;
    assert_eq!(
        execute(&state, input(get(&start))).await.unwrap().status,
        302
    );
}

#[tokio::test]
async fn tls_flag_mirrors_the_settings() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200))
        .mount(&server)
        .await;
    let (_cache, state) = test_state().await;
    with_settings(&state, |settings| settings.verify_tls = false).await;
    let response = execute(&state, input(get(server.uri()))).await.unwrap();
    assert!(response.tls_verification_disabled);
}

async fn slow_server() -> MockServer {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_string("late")
                .set_delay(Duration::from_secs(10)),
        )
        .mount(&server)
        .await;
    server
}

#[tokio::test]
async fn cancel_aborts_the_execution_and_cleans_up() {
    let server = slow_server().await;
    let (cache, state) = test_state().await;
    let request = input(get(server.uri()));
    let id = request.execution_id.to_uppercase();

    let (result, ()) = tokio::join!(execute(&state, request), async {
        tokio::time::sleep(Duration::from_millis(200)).await;
        cancel(&state.executions, &id);
    });

    assert_eq!(result.unwrap_err().code, ErrorCode::Cancelled);
    assert!(state.executions.is_empty());
    assert_eq!(files_in(&cache.path().join("responses")), 0);

    cancel(&state.executions, &Uuid::now_v7().to_string());
    cancel(&state.executions, "not-a-uuid");
}

#[tokio::test]
async fn an_execution_id_in_flight_cannot_be_reused() {
    let server = slow_server().await;
    let (_cache, state) = test_state().await;
    let first = input(get(server.uri()));
    let mut second = input(get(server.uri()));
    second.execution_id = first.execution_id.clone();
    let id = first.execution_id.clone();

    let (first_result, second_result) = tokio::join!(execute(&state, first), async {
        tokio::time::sleep(Duration::from_millis(100)).await;
        let result = execute(&state, second).await;
        cancel(&state.executions, &id);
        result
    });

    let error = second_result.unwrap_err();
    assert_eq!(error.code, ErrorCode::Validation);
    assert_eq!(error.details.unwrap()["field"], Value::from("executionId"));
    assert_eq!(first_result.unwrap_err().code, ErrorCode::Cancelled);
}

async fn history_count(state: &AppState) -> usize {
    db::history::list(&state.db(), 200, None)
        .await
        .unwrap()
        .len()
}

#[tokio::test]
async fn history_keeps_the_unresolved_draft() {
    let server = MockServer::start().await;
    Mock::given(header("authorization", "Bearer s3cret"))
        .respond_with(ResponseTemplate::new(200))
        .expect(1)
        .mount(&server)
        .await;
    let (_cache, state) = test_state().await;
    let environment = db::environments::save(
        &state.db(),
        &Environment {
            id: None,
            group_id: None,
            name: "Dev".into(),
            is_active: true,
            variables: vec![EnvironmentVariable {
                id: None,
                key: "token".into(),
                value: "s3cret".into(),
                is_secret: true,
                enabled: true,
            }],
        },
    )
    .await
    .unwrap();
    let mut request = get(server.uri());
    request.auth = Auth::Bearer {
        token: "{{token}}".into(),
    };
    let mut input = input(request.clone());
    input.environment_id = environment.id.clone();
    input.request_id = Some("not-saved".into());

    let response = execute(&state, input).await.unwrap();
    let entry = db::history::get(&state.db(), response.history_entry_id.as_deref().unwrap())
        .await
        .unwrap();
    assert_eq!(entry.request, request);
    assert_eq!(entry.environment_id, environment.id);
    assert_eq!(entry.request_id, None);
    let stored = serde_json::to_string(&entry).unwrap();
    assert!(!stored.contains("s3cret"));
}

#[tokio::test]
async fn network_failures_are_recorded() {
    let port = {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    };
    let (_cache, state) = test_state().await;
    execute(&state, input(get(format!("http://127.0.0.1:{port}/"))))
        .await
        .unwrap_err();

    let entries = db::history::list(&state.db(), 10, None).await.unwrap();
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].error_code.as_deref(), Some("network"));
    assert_eq!(entries[0].status_code, None);
    let entry = db::history::get(&state.db(), &entries[0].id).await.unwrap();
    assert_eq!(
        entry.error_message.as_deref(),
        Some("Could not connect to the server.")
    );
}

#[tokio::test]
async fn cancelled_and_pre_send_failures_are_not_recorded() {
    let server = slow_server().await;
    let (_cache, state) = test_state().await;

    execute(&state, input(get("example.com")))
        .await
        .unwrap_err();
    let mut binary = get(server.uri());
    binary.body = RequestBody::Binary { file_path: None };
    execute(&state, input(binary)).await.unwrap_err();

    let request = input(get(server.uri()));
    let id = request.execution_id.clone();
    let (result, ()) = tokio::join!(execute(&state, request), async {
        tokio::time::sleep(Duration::from_millis(100)).await;
        cancel(&state.executions, &id);
    });
    assert_eq!(result.unwrap_err().code, ErrorCode::Cancelled);

    assert_eq!(history_count(&state).await, 0);
}

#[tokio::test]
async fn a_history_failure_does_not_fail_the_request() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_body_string("ok"))
        .mount(&server)
        .await;
    let (_cache, state) = test_state().await;
    sqlx::query("DROP TABLE history_entries")
        .execute(&state.db())
        .await
        .unwrap();

    let response = execute(&state, input(get(server.uri()))).await.unwrap();
    assert_eq!(response.status, 200);
    assert_eq!(response.history_entry_id, None);
}

#[tokio::test]
async fn the_history_limit_is_honored_and_zero_records_nothing() {
    use crate::models::settings::DataSettings;
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_body_string("ok"))
        .mount(&server)
        .await;
    let (_cache, state) = test_state().await;

    db::settings::update_data(&state.db(), &DataSettings { history_limit: 0 })
        .await
        .unwrap();
    let response = execute(&state, input(get(server.uri()))).await.unwrap();
    assert_eq!(response.status, 200);
    assert_eq!(response.history_entry_id, None);
    assert_eq!(history_count(&state).await, 0);

    db::settings::update_data(&state.db(), &DataSettings { history_limit: 100 })
        .await
        .unwrap();
    let response = execute(&state, input(get(server.uri()))).await.unwrap();
    assert!(response.history_entry_id.is_some());
    assert_eq!(history_count(&state).await, 1);
}
