//! Builds the shared `reqwest::Client` from the global HTTP settings
//! (ADR-0006). The total timeout is not set here: it is applied per request.

use std::time::Duration;

use reqwest::redirect;

use crate::error::AppError;
use crate::models::settings::HttpSettings;

/// Fixed connect timeout (ADR-0006).
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
/// Maximum redirect hops when following redirects is on.
pub const MAX_REDIRECTS: usize = 10;

/// `User-Agent` sent by default; a user header with the same name replaces it.
pub fn user_agent() -> String {
    format!("banqeer/{}", env!("CARGO_PKG_VERSION"))
}

/// Creates a client for `settings`. No cookie store is configured.
pub fn build_client(settings: &HttpSettings) -> Result<reqwest::Client, AppError> {
    let redirect_policy = if settings.follow_redirects {
        redirect::Policy::limited(MAX_REDIRECTS)
    } else {
        redirect::Policy::none()
    };

    reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .redirect(redirect_policy)
        .tls_danger_accept_invalid_certs(!settings.verify_tls)
        .user_agent(user_agent())
        .build()
        .map_err(|_| AppError::internal("Could not create the HTTP client."))
}

/// Whether moving from `old` to `new` requires a new client. Only redirect
/// and TLS settings are built into the client.
pub fn needs_rebuild(old: &HttpSettings, new: &HttpSettings) -> bool {
    old.follow_redirects != new.follow_redirects || old.verify_tls != new.verify_tls
}

#[cfg(test)]
mod tests {
    use super::*;
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    fn settings(follow_redirects: bool, verify_tls: bool) -> HttpSettings {
        HttpSettings {
            timeout_ms: 0,
            follow_redirects,
            verify_tls,
        }
    }

    #[test]
    fn builds_for_every_redirect_and_tls_combination() {
        for follow in [true, false] {
            for verify in [true, false] {
                assert!(build_client(&settings(follow, verify)).is_ok());
            }
        }
    }

    #[test]
    fn rebuild_only_for_redirect_or_tls_changes() {
        let base = HttpSettings::default();
        let timeout_only = HttpSettings {
            timeout_ms: 5_000,
            ..base
        };
        assert!(!needs_rebuild(&base, &timeout_only));
        assert!(needs_rebuild(&base, &settings(false, true)));
        assert!(needs_rebuild(&base, &settings(true, false)));
    }

    async fn redirect_server() -> MockServer {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/start"))
            .respond_with(ResponseTemplate::new(302).insert_header("Location", "/end"))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/end"))
            .respond_with(ResponseTemplate::new(200).set_body_string("done"))
            .mount(&server)
            .await;
        server
    }

    #[tokio::test]
    async fn follows_redirects_when_enabled() {
        let server = redirect_server().await;
        let client = build_client(&settings(true, true)).unwrap();
        let response = client
            .get(format!("{}/start", server.uri()))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 200);
        assert_eq!(response.text().await.unwrap(), "done");
    }

    #[tokio::test]
    async fn returns_the_redirect_when_disabled() {
        let server = redirect_server().await;
        let client = build_client(&settings(false, true)).unwrap();
        let response = client
            .get(format!("{}/start", server.uri()))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 302);
        assert_eq!(response.headers()["location"], "/end");
    }

    #[tokio::test]
    async fn stops_after_the_maximum_number_of_redirects() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/loop"))
            .respond_with(ResponseTemplate::new(302).insert_header("Location", "/loop"))
            .mount(&server)
            .await;

        let client = build_client(&settings(true, true)).unwrap();
        let error = client
            .get(format!("{}/loop", server.uri()))
            .send()
            .await
            .unwrap_err();
        assert!(error.is_redirect());
        let hops = server.received_requests().await.unwrap().len();
        assert_eq!(hops, MAX_REDIRECTS + 1);
    }

    #[tokio::test]
    async fn sends_the_banqeer_user_agent() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(204))
            .mount(&server)
            .await;

        let client = build_client(&HttpSettings::default()).unwrap();
        client.get(server.uri()).send().await.unwrap();

        let requests = server.received_requests().await.unwrap();
        assert_eq!(requests[0].headers["user-agent"], user_agent().as_str());
    }
}
