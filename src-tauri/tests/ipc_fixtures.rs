//! IPC contract fixtures (ADR-0005): serialize representative values of every
//! IPC type to `fixtures/ipc/*.json`. Vitest parses them with the Zod schemas.

use std::path::PathBuf;

use banqeer_lib::error::{AppError, ErrorCode, NetworkErrorKind};
use banqeer_lib::models::app::AppInfo;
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
