//! Global HTTP settings (ADR-0006, `settings_get` / `settings_update`) and
//! interface settings (ADR-0013, `ui_settings_get` / `ui_settings_update`).

use serde::{Deserialize, Serialize};

use crate::error::AppError;

/// `app_settings` key for [`HttpSettings::timeout_ms`].
pub const KEY_TIMEOUT_MS: &str = "http.timeoutMs";
/// `app_settings` key for [`HttpSettings::follow_redirects`].
pub const KEY_FOLLOW_REDIRECTS: &str = "http.followRedirects";
/// `app_settings` key for [`HttpSettings::verify_tls`].
pub const KEY_VERIFY_TLS: &str = "http.verifyTls";

/// Largest integer a JavaScript number represents exactly
/// (`Number.MAX_SAFE_INTEGER`), so the value round-trips through the webview.
pub const MAX_TIMEOUT_MS: u64 = 9_007_199_254_740_991;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HttpSettings {
    /// Total request timeout in milliseconds; `0` means no limit.
    pub timeout_ms: u64,
    /// Follow up to 10 redirects when `true`.
    pub follow_redirects: bool,
    /// Verify TLS certificates when `true`.
    pub verify_tls: bool,
}

impl Default for HttpSettings {
    fn default() -> Self {
        Self {
            timeout_ms: 0,
            follow_redirects: true,
            verify_tls: true,
        }
    }
}

impl HttpSettings {
    /// Checks the values serde cannot express.
    pub fn validate(&self) -> Result<(), AppError> {
        if self.timeout_ms > MAX_TIMEOUT_MS {
            return Err(AppError::validation(
                "timeoutMs",
                "The timeout is too large.",
            ));
        }
        Ok(())
    }
}

/// `app_settings` key for [`UiSettings::theme`].
pub const KEY_THEME: &str = "ui.theme";

/// Appearance choice (ADR-0013). `System` follows the operating system.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    Light,
    Dark,
    #[default]
    System,
}

/// Interface settings, kept apart from [`HttpSettings`] so a change never
/// rebuilds the HTTP client.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UiSettings {
    pub theme: Theme,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use serde_json::json;

    #[test]
    fn default_matches_the_documented_values() {
        let settings = HttpSettings::default();
        assert_eq!(settings.timeout_ms, 0);
        assert!(settings.follow_redirects);
        assert!(settings.verify_tls);
    }

    #[test]
    fn serializes_in_camel_case_and_round_trips() {
        let settings = HttpSettings {
            timeout_ms: 30_000,
            follow_redirects: false,
            verify_tls: false,
        };
        let value = serde_json::to_value(settings).unwrap();
        assert_eq!(
            value,
            json!({ "timeoutMs": 30000, "followRedirects": false, "verifyTls": false })
        );
        let back: HttpSettings = serde_json::from_value(value).unwrap();
        assert_eq!(back, settings);
    }

    #[test]
    fn rejects_unknown_and_missing_fields() {
        let extra = json!({
            "timeoutMs": 0, "followRedirects": true, "verifyTls": true, "proxy": "x"
        });
        assert!(serde_json::from_value::<HttpSettings>(extra).is_err());

        let missing = json!({ "timeoutMs": 0, "followRedirects": true });
        assert!(serde_json::from_value::<HttpSettings>(missing).is_err());
    }

    #[test]
    fn rejects_negative_and_fractional_timeouts() {
        for timeout in [json!(-1), json!(1.5)] {
            let value = json!({ "timeoutMs": timeout, "followRedirects": true, "verifyTls": true });
            assert!(serde_json::from_value::<HttpSettings>(value).is_err());
        }
    }

    #[test]
    fn validate_accepts_the_js_safe_integer_limit() {
        let settings = HttpSettings {
            timeout_ms: MAX_TIMEOUT_MS,
            ..HttpSettings::default()
        };
        assert!(settings.validate().is_ok());
    }

    #[test]
    fn validate_rejects_timeouts_above_the_js_safe_integer() {
        let settings = HttpSettings {
            timeout_ms: MAX_TIMEOUT_MS + 1,
            ..HttpSettings::default()
        };
        let error = settings.validate().unwrap_err();
        assert_eq!(error.code, ErrorCode::Validation);
        assert_eq!(error.details.unwrap()["field"], json!("timeoutMs"));
    }

    #[test]
    fn ui_settings_default_to_system_and_are_strict() {
        assert_eq!(UiSettings::default().theme, Theme::System);
        for (theme, text) in [
            (Theme::Light, "light"),
            (Theme::Dark, "dark"),
            (Theme::System, "system"),
        ] {
            let value = serde_json::to_value(UiSettings { theme }).unwrap();
            assert_eq!(value, json!({ "theme": text }));
            assert_eq!(
                serde_json::from_value::<UiSettings>(value).unwrap().theme,
                theme
            );
        }
        for bad in [
            json!({ "theme": "Dark" }),
            json!({ "theme": "blue" }),
            json!({}),
            json!({ "theme": "dark", "accent": "red" }),
        ] {
            assert!(serde_json::from_value::<UiSettings>(bad).is_err());
        }
    }
}
