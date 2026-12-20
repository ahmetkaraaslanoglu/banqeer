//! IPC contract fixtures (ADR-0005): serialize representative values of every
//! IPC type to `fixtures/ipc/*.json`. Vitest parses them with the Zod schemas.

use std::path::PathBuf;

use banqeer_lib::error::{AppError, ErrorCode, NetworkErrorKind};
use banqeer_lib::models::app::AppInfo;
use banqeer_lib::models::collection::{CollectionTree, FolderNode, RequestSummary, SavedRequest};
use banqeer_lib::models::curl::CurlImport;
use banqeer_lib::models::environment::{Environment, EnvironmentGroup, EnvironmentVariable};
use banqeer_lib::models::history::{HistoryEntry, HistoryEntrySummary};
use banqeer_lib::models::http::{HttpResponse, ResponseBody, ResponseHeader};
use banqeer_lib::models::request::{
    ApiKeyLocation, Auth, HttpMethod, KeyValue, MultipartPart, RequestBody, RequestDraft,
};
use banqeer_lib::models::response::SavedBody;
use banqeer_lib::models::settings::{
    DataSettings, EditorSettings, HttpSettings, Theme, UiSettings,
};
use banqeer_lib::models::tab::TabState;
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
            name: "banqeer".to_owned(),
            version: "1.0.0".to_owned(),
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

#[test]
fn write_ui_settings_fixture() {
    let custom = EditorSettings {
        font_size: 14,
        tab_size: 4,
        word_wrap: true,
        auto_pretty: false,
        auto_close_brackets: false,
    };
    let settings = [
        (Theme::Light, EditorSettings::default()),
        (Theme::Dark, custom),
        (Theme::System, EditorSettings::default()),
    ]
    .map(|(theme, editor)| UiSettings { theme, editor });
    write_fixture("ui_settings", &settings);
}

#[test]
fn write_data_settings_fixture() {
    let settings = [0, 100, 500, 1000].map(|history_limit| DataSettings { history_limit });
    write_fixture("data_settings", &settings);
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
            description: None,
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
            group_id: None,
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
            group_id: Some("0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1b01".to_owned()),
            name: "Production".to_owned(),
            is_active: false,
            variables: vec![],
        },
        Environment {
            id: None,
            group_id: None,
            name: "New environment".to_owned(),
            is_active: false,
            variables: vec![env_var(None, "host", "example.com", false, true)],
        },
    ];
    write_fixture("environment", &environments);
}

#[test]
fn write_environment_group_fixture() {
    let groups = [
        EnvironmentGroup {
            id: Some("0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1b01".to_owned()),
            name: "Buca Belediyesi".to_owned(),
            variables: vec![
                env_var(
                    Some("0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1b02"),
                    "baseUrl",
                    "https://api.example.test",
                    false,
                    true,
                ),
                env_var(
                    Some("0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1b03"),
                    "clientSecret",
                    "group-secret",
                    true,
                    true,
                ),
            ],
        },
        EnvironmentGroup {
            id: None,
            name: "New group".to_owned(),
            variables: vec![],
        },
    ];
    write_fixture("environment_group", &groups);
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

fn history_draft() -> RequestDraft {
    RequestDraft {
        method: HttpMethod::Post,
        url: "{{baseUrl}}/users".to_owned(),
        params: vec![row("page", "1", true)],
        headers: vec![row("Content-Type", "application/json", true)],
        body: RequestBody::Json {
            text: "{\"name\": \"{{name}}\"}".to_owned(),
        },
        auth: Auth::Bearer {
            token: "{{token}}".to_owned(),
        },
        description: None,
    }
}

#[test]
fn write_history_summary_fixture() {
    let summaries = [
        HistoryEntrySummary {
            id: "0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1c01".to_owned(),
            method: HttpMethod::Get,
            url: "{{baseUrl}}/users".to_owned(),
            status_code: Some(200),
            duration_ms: Some(42),
            error_code: None,
            created_at: "2026-12-02T10:00:00.000Z".to_owned(),
        },
        HistoryEntrySummary {
            id: "0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1c02".to_owned(),
            method: HttpMethod::Delete,
            url: "https://unreachable.example/items/1".to_owned(),
            status_code: None,
            duration_ms: Some(30_000),
            error_code: Some("network".to_owned()),
            created_at: "2026-12-02T10:01:00.000Z".to_owned(),
        },
    ];
    write_fixture("history_summary", &summaries);
}

#[test]
fn write_history_entry_fixture() {
    let base = HistoryEntry {
        id: "0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1d01".to_owned(),
        method: HttpMethod::Post,
        url: "{{baseUrl}}/users".to_owned(),
        status_code: Some(201),
        duration_ms: Some(87),
        error_code: None,
        created_at: "2026-12-02T10:00:00.000Z".to_owned(),
        request_id: Some("0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1d02".to_owned()),
        environment_id: Some("0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1d03".to_owned()),
        request: history_draft(),
        status_text: Some("Created".to_owned()),
        size_bytes: Some(17),
        response_headers: Some(vec![
            response_header("content-type", "application/json"),
            response_header("set-cookie", "a=1"),
            response_header("set-cookie", "b=2"),
        ]),
        content_type: Some("application/json".to_owned()),
        response_body: Some("{\"id\": \"u-1\"}".to_owned()),
        response_body_truncated: false,
        error_message: None,
    };
    let binary = HistoryEntry {
        id: "0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1d04".to_owned(),
        method: HttpMethod::Get,
        url: "https://example.com/logo.png".to_owned(),
        status_code: Some(200),
        request_id: None,
        environment_id: None,
        request: RequestDraft {
            url: "https://example.com/logo.png".to_owned(),
            ..RequestDraft::default()
        },
        status_text: Some("OK".to_owned()),
        size_bytes: Some(5000),
        response_headers: Some(vec![response_header("content-type", "image/png")]),
        content_type: Some("image/png".to_owned()),
        response_body: None,
        ..base.clone()
    };
    let failure = HistoryEntry {
        id: "0193a6f2-6b1e-7c3a-9d41-5f2e8b7c1d05".to_owned(),
        status_code: None,
        duration_ms: Some(30_000),
        error_code: Some("network".to_owned()),
        status_text: None,
        size_bytes: None,
        response_headers: None,
        content_type: None,
        response_body: None,
        response_body_truncated: false,
        error_message: Some("Could not connect to the server.".to_owned()),
        ..base.clone()
    };
    write_fixture("history_entry", &[base, binary, failure]);
}

const STAMP: &str = "2026-12-02T10:00:00.000Z";

fn summary(id: &str, name: &str, method: HttpMethod, sort_order: i64) -> RequestSummary {
    RequestSummary {
        id: id.to_owned(),
        name: name.to_owned(),
        method,
        sort_order,
    }
}

fn folder_node(id: &str, parent: Option<&str>, name: &str, sort_order: i64) -> FolderNode {
    FolderNode {
        id: id.to_owned(),
        collection_id: "0193a6f2-0000-7000-8000-00000000c001".to_owned(),
        parent_folder_id: parent.map(str::to_owned),
        name: name.to_owned(),
        description: None,
        sort_order,
        created_at: STAMP.to_owned(),
        updated_at: STAMP.to_owned(),
        folders: Vec::new(),
        requests: Vec::new(),
    }
}

#[test]
fn write_collection_tree_fixture() {
    let mut admin = folder_node(
        "0193a6f2-0000-7000-8000-00000000f002",
        Some("0193a6f2-0000-7000-8000-00000000f001"),
        "Admin",
        0,
    );
    admin.requests = vec![summary(
        "0193a6f2-0000-7000-8000-00000000a003",
        "Delete user",
        HttpMethod::Delete,
        0,
    )];
    let mut users = folder_node("0193a6f2-0000-7000-8000-00000000f001", None, "Users", 0);
    users.folders = vec![admin];
    users.requests = vec![
        summary(
            "0193a6f2-0000-7000-8000-00000000a001",
            "List users",
            HttpMethod::Get,
            0,
        ),
        summary(
            "0193a6f2-0000-7000-8000-00000000a002",
            "Create user",
            HttpMethod::Post,
            1,
        ),
    ];
    let api = CollectionTree {
        id: "0193a6f2-0000-7000-8000-00000000c001".to_owned(),
        name: "Demo API".to_owned(),
        description: Some("Sample requests".to_owned()),
        sort_order: 0,
        created_at: STAMP.to_owned(),
        updated_at: STAMP.to_owned(),
        folders: vec![users],
        requests: vec![summary(
            "0193a6f2-0000-7000-8000-00000000a004",
            "Health",
            HttpMethod::Head,
            0,
        )],
    };
    let empty = CollectionTree {
        id: "0193a6f2-0000-7000-8000-00000000c002".to_owned(),
        name: "Empty".to_owned(),
        description: None,
        sort_order: 1,
        created_at: STAMP.to_owned(),
        updated_at: STAMP.to_owned(),
        folders: Vec::new(),
        requests: Vec::new(),
    };
    write_fixture("collection_tree", &[api, empty]);
}

#[test]
fn write_saved_request_fixture() {
    let root = SavedRequest {
        id: "0193a6f2-0000-7000-8000-00000000a004".to_owned(),
        collection_id: "0193a6f2-0000-7000-8000-00000000c001".to_owned(),
        folder_id: None,
        name: "Health".to_owned(),
        sort_order: 0,
        draft: RequestDraft {
            method: HttpMethod::Head,
            url: "{{baseUrl}}/health".to_owned(),
            ..RequestDraft::default()
        },
        created_at: STAMP.to_owned(),
        updated_at: STAMP.to_owned(),
    };
    let in_folder = SavedRequest {
        id: "0193a6f2-0000-7000-8000-00000000a002".to_owned(),
        folder_id: Some("0193a6f2-0000-7000-8000-00000000f001".to_owned()),
        name: "Create user".to_owned(),
        sort_order: 1,
        draft: history_draft(),
        ..root.clone()
    };
    write_fixture("saved_request", &[root, in_folder]);
}

#[test]
fn write_tab_state_fixture() {
    let clean = TabState {
        id: "0193a6f2-0000-7000-8000-00000000b001".to_owned(),
        request_id: Some("0193a6f2-0000-7000-8000-00000000a004".to_owned()),
        title: "Health".to_owned(),
        draft: None,
        position: 0,
        is_active: false,
    };
    let dirty = TabState {
        id: "0193a6f2-0000-7000-8000-00000000b002".to_owned(),
        request_id: Some("0193a6f2-0000-7000-8000-00000000a002".to_owned()),
        title: "Create user".to_owned(),
        draft: Some(history_draft()),
        position: 1,
        is_active: true,
    };
    let scratch = TabState {
        id: "0193a6f2-0000-7000-8000-00000000b003".to_owned(),
        request_id: None,
        title: "Untitled request".to_owned(),
        draft: Some(RequestDraft::default()),
        position: 2,
        is_active: false,
    };
    write_fixture("tab_state", &[clean, dirty, scratch]);
}

#[test]
fn write_saved_body_fixture() {
    write_fixture(
        "saved_body",
        &[SavedBody {
            saved_path: "/Users/example/Downloads/response.json".to_owned(),
            bytes_written: 5_242_880,
        }],
    );
}

#[test]
fn write_curl_import_fixture() {
    write_fixture(
        "curl_import",
        &[CurlImport {
            draft: history_draft(),
            warnings: vec![
                "Ignored option --max-time.".to_owned(),
                "Ignored unsupported option --http2.".to_owned(),
            ],
        }],
    );
}
