//! IPC contract fixtures (ADR-0005): serialize representative values of every
//! IPC type to `fixtures/ipc/*.json`. Vitest parses them with the Zod schemas.

use std::path::PathBuf;

use banqeer_lib::error::{AppError, ErrorCode, NetworkErrorKind};
use banqeer_lib::models::app::AppInfo;
use banqeer_lib::models::environment::{Environment, EnvironmentVariable};
use banqeer_lib::models::http::{HttpResponse, ResponseBody, ResponseHeader};
use banqeer_lib::models::request::{
    ApiKeyLocation, Auth, HttpMethod, KeyValue, MultipartPart, RequestBody, RequestDraft,
};
use banqeer_lib::models::settings::HttpSettings;
use serde::Serialize;

fn write_fixture(name: &str, value: &impl Serialize) {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("fixtures")
        .join("ipc");
    std::fs::create_dir_all(&dir).unwrap();
    let mut json = serde_json::to_string_pretty(value).unwrap();
    json.push('\n');
    std::fs::write(dir.join(format!("{name}.json")), json).unwrap();
}

fn sample_error(code: ErrorCode) -> AppError {
    match code {
        ErrorCode::Validation => AppError::validation("name", "Name is required."),
        ErrorCode::Network => {
            AppError::network(NetworkErrorKind::Timeout, "The request timed out.")
        }
        other => AppError::new(other, "Something went wrong."),
    }
}

#[test]
fn write_app_info_fixture() {
    write_fixture(
        "app_info",
        &AppInfo {
            name: "Banqeer".to_owned(),
            version: "0.1.0".to_owned(),
        },
    );
}

#[test]
fn write_app_error_fixture() {
    let errors: Vec<AppError> = ErrorCode::ALL.into_iter().map(sample_error).collect();
    write_fixture("app_error", &errors);
}

#[test]
fn write_http_settings_fixture() {
    let settings = [
        HttpSettings::default(),
        HttpSettings {
            timeout_ms: 30_000,
            follow_redirects: false,
            verify_tls: false,
        },
    ];
    write_fixture("http_settings", &settings);
}

fn row(key: &str, value: &str, enabled: bool) -> KeyValue {
    KeyValue {
        key: key.to_owned(),
        value: value.to_owned(),
        enabled,
    }
}

#[test]
fn write_request_draft_fixture() {
    let bodies = [
        RequestBody::Json {
            text: "{\"id\": \"{{id}}\"}".to_owned(),
        },
        RequestBody::Raw {
            text: "hello".to_owned(),
            content_type: "text/plain".to_owned(),
        },
        RequestBody::FormUrlEncoded {
            fields: vec![row("name", "{{name}}", true), row("off", "x", false)],
        },
        RequestBody::Multipart {
            parts: vec![
                MultipartPart::Text {
                    key: "title".to_owned(),
                    value: "Report".to_owned(),
                    enabled: true,
                },
                MultipartPart::File {
                    key: "file".to_owned(),
                    file_path: "/Users/me/report.pdf".to_owned(),
                    enabled: false,
                },
            ],
        },
        RequestBody::Binary { file_path: None },
        RequestBody::Binary {
            file_path: Some("/Users/me/image.png".to_owned()),
        },
    ];
    let auths = [
        Auth::Basic {
            username: "{{user}}".to_owned(),
            password: "{{password}}".to_owned(),
        },
        Auth::Bearer {
            token: "{{token}}".to_owned(),
        },
        Auth::ApiKey {
            key: "X-API-Key".to_owned(),
            value: "{{apiKey}}".to_owned(),
            location: ApiKeyLocation::Header,
        },
        Auth::ApiKey {
            key: "api_key".to_owned(),
            value: "{{apiKey}}".to_owned(),
            location: ApiKeyLocation::Query,
        },
    ];

    let mut drafts = vec![RequestDraft::default()];
    for (index, method) in HttpMethod::ALL.into_iter().enumerate() {
        drafts.push(RequestDraft {
            method,
            url: "{{baseUrl}}/users".to_owned(),
            params: vec![row("page", "1", true), row("debug", "true", false)],
            headers: vec![row("Accept", "application/json", true)],
            body: bodies[index % bodies.len()].clone(),
            auth: auths[index % auths.len()].clone(),
        });
    }
    write_fixture("request_draft", &drafts);
}

fn env_var(
    id: Option<&str>,
    key: &str,
    value: &str,
    is_secret: bool,
    enabled: bool,
) -> EnvironmentVariable {
    EnvironmentVariable {
        id: id.map(str::to_owned),
        key: key.to_owned(),
        value: value.to_owned(),
        is_secret,
        enabled,
    }
}

#[test]
fn write_environment_fixture() {
    let environments = [
        Environment {
            id: Some("0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1a01".to_owned()),
            name: "Development".to_owned(),
            is_active: true,
            variables: vec![
                env_var(
                    Some("0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1a02"),
                    "baseUrl",
                    "http://localhost:3000",
                    false,
                    true,
                ),
                env_var(
                    Some("0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1a03"),
                    "token",
                    "dev-token",
                    true,
                    true,
                ),
                env_var(
                    Some("0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1a04"),
                    "debug",
                    "",
                    false,
                    false,
                ),
            ],
        },
        Environment {
            id: Some("0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1a05".to_owned()),
            name: "Production".to_owned(),
            is_active: false,
            variables: vec![],
        },
        Environment {
            id: None,
            name: "New environment".to_owned(),
            is_active: false,
            variables: vec![env_var(None, "host", "example.com", false, true)],
        },
    ];
    write_fixture("environment", &environments);
}

fn response_header(key: &str, value: &str) -> ResponseHeader {
    ResponseHeader {
        key: key.to_owned(),
        value: value.to_owned(),
    }
}

#[test]
fn write_http_response_fixture() {
    let responses = [
        HttpResponse {
            execution_id: "0193a6f2-6b1e-4c3a-9d41-5f2e8b7c1b01".to_owned(),
            status: 200,
            status_text: "OK".to_owned(),
            headers: vec![response_header("content-type", "application/json")],
            content_type: Some("application/json".to_owned()),
            body: ResponseBody::Text {
                text: "{\"ok\":true}".to_owned(),
                truncated: false,
            },
            size_bytes: 11,
            duration_ms: 42,
            unresolved_variables: vec![],
            tls_verification_disabled: false,
            history_entry_id: None,
        },
        HttpResponse {
            execution_id: "0193a6f2-6b1e-4c3a-9d41-5f2e8b7c1b02".to_owned(),
            status: 404,
            status_text: "Not Found".to_owned(),
            headers: vec![response_header("content-type", "text/html; charset=utf-8")],
            content_type: Some("text/html; charset=utf-8".to_owned()),
            body: ResponseBody::Text {
                text: "<html>".to_owned(),
                truncated: true,
            },
            size_bytes: 3_145_728,
            duration_ms: 910,
            unresolved_variables: vec!["baseUrl".to_owned(), "token".to_owned()],
            tls_verification_disabled: true,
            history_entry_id: None,
        },
        HttpResponse {
            execution_id: "0193a6f2-6b1e-4c3a-9d41-5f2e8b7c1b03".to_owned(),
            status: 200,
            status_text: "OK".to_owned(),
            headers: vec![response_header("content-type", "image/png")],
            content_type: Some("image/png".to_owned()),
            body: ResponseBody::Binary {},
            size_bytes: 5000,
            duration_ms: 7,
            unresolved_variables: vec![],
            tls_verification_disabled: false,
            history_entry_id: None,
        },
        HttpResponse {
            execution_id: "0193a6f2-6b1e-4c3a-9d41-5f2e8b7c1b04".to_owned(),
            status: 599,
            status_text: String::new(),
            headers: vec![
                response_header("set-cookie", "a=1"),
                response_header("set-cookie", "b=2"),
            ],
            content_type: None,
            body: ResponseBody::Text {
                text: String::new(),
                truncated: false,
            },
            size_bytes: 0,
            duration_ms: 0,
            unresolved_variables: vec![],
            tls_verification_disabled: false,
            history_entry_id: Some("0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1b05".to_owned()),
        },
    ];
    write_fixture("http_response", &responses);
}
