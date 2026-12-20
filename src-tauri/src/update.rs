//! Checking for a newer banqeer release on GitHub (ADR-0022).
//!
//! The only request banqeer makes on its own, and only when the user asks or
//! turned the automatic check on. It sends nothing but the request itself.

use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, ErrorCode};

/// The GitHub API address of the latest published release.
pub const LATEST_RELEASE_URL: &str =
    "https://api.github.com/repos/ahmetkaraaslanoglu/banqeer/releases/latest";

/// The result of a check.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub available: bool,
}

/// `(major, minor, patch)` of `1.2.3`, `v1.2.3`, or `1.2.3-beta`; `None` when
/// it is not a version.
pub fn parse_version(text: &str) -> Option<(u64, u64, u64)> {
    let core = text.trim().trim_start_matches('v');
    let core = core.split(['-', '+']).next()?;
    let mut parts = core.split('.').map(|part| part.parse::<u64>().ok());
    let version = (
        parts.next()??,
        parts.next()??,
        parts.next().flatten().unwrap_or(0),
    );
    if parts.next().is_some() {
        return None;
    }
    Some(version)
}

/// Compares the latest release tag with the running version.
pub fn compare(current: &str, latest_tag: &str) -> Result<UpdateInfo, AppError> {
    let unknown = || AppError::new(ErrorCode::Parse, "The latest version could not be read.");
    let latest = parse_version(latest_tag).ok_or_else(unknown)?;
    let running = parse_version(current).ok_or_else(unknown)?;
    Ok(UpdateInfo {
        current_version: current.to_owned(),
        latest_version: format!("{}.{}.{}", latest.0, latest.1, latest.2),
        available: latest > running,
    })
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
}

/// Asks GitHub for the latest release and compares it with `current`.
pub async fn check(current: &str) -> Result<UpdateInfo, AppError> {
    check_at(LATEST_RELEASE_URL, current).await
}

/// [`check`] against `url` (tests use a local server).
pub async fn check_at(url: &str, current: &str) -> Result<UpdateInfo, AppError> {
    let failed = || {
        AppError::new(
            ErrorCode::Network,
            "Couldn't reach GitHub to check for updates.",
        )
    };
    let client = reqwest::Client::builder()
        .user_agent(format!("banqeer/{current}"))
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|_| failed())?;
    let response = client
        .get(url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|_| failed())?;
    if !response.status().is_success() {
        return Err(failed());
    }
    let bytes = response.bytes().await.map_err(|_| failed())?;
    let release: Release = serde_json::from_slice(&bytes)
        .map_err(|_| AppError::new(ErrorCode::Parse, "The latest version could not be read."))?;
    compare(current, &release.tag_name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use wiremock::matchers::{header, method};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    #[test]
    fn parses_versions() {
        assert_eq!(parse_version("v1.2.3"), Some((1, 2, 3)));
        assert_eq!(parse_version("1.10.0-beta.1"), Some((1, 10, 0)));
        assert_eq!(parse_version("2.0"), Some((2, 0, 0)));
        assert_eq!(parse_version("latest"), None);
        assert_eq!(parse_version("1.2.3.4"), None);
    }

    #[test]
    fn compares_numerically() {
        assert!(compare("1.9.0", "v1.10.0").unwrap().available);
        assert!(!compare("1.3.0", "v1.3.0").unwrap().available);
        assert!(!compare("1.4.0", "v1.3.0").unwrap().available);
        let info = compare("1.3.0", "v2.0.0").unwrap();
        assert_eq!(info.latest_version, "2.0.0");
        assert_eq!(info.current_version, "1.3.0");
        assert_eq!(
            compare("1.3.0", "nightly").unwrap_err().code,
            ErrorCode::Parse
        );
    }

    #[tokio::test]
    async fn asks_github_and_compares() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(header("user-agent", "banqeer/1.3.0"))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_json(serde_json::json!({ "tag_name": "v1.4.0", "name": "x" })),
            )
            .mount(&server)
            .await;
        let info = check_at(&server.uri(), "1.3.0").await.unwrap();
        assert!(info.available);
        assert_eq!(info.latest_version, "1.4.0");
    }

    #[tokio::test]
    async fn failures_are_network_or_parse_errors() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(403))
            .mount(&server)
            .await;
        assert_eq!(
            check_at(&server.uri(), "1.3.0").await.unwrap_err().code,
            ErrorCode::Network
        );
        let bad = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(200).set_body_string("not json"))
            .mount(&bad)
            .await;
        assert_eq!(
            check_at(&bad.uri(), "1.3.0").await.unwrap_err().code,
            ErrorCode::Parse
        );
    }
}
