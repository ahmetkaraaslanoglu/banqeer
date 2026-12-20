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

/// `app_settings` keys of [`EditorSettings`] (ADR-0016).
pub const KEY_EDITOR_FONT_SIZE: &str = "ui.editor.fontSize";
pub const KEY_EDITOR_TAB_SIZE: &str = "ui.editor.tabSize";
pub const KEY_EDITOR_WORD_WRAP: &str = "ui.editor.wordWrap";
pub const KEY_EDITOR_AUTO_PRETTY: &str = "ui.editor.autoPretty";
pub const KEY_EDITOR_AUTO_CLOSE_BRACKETS: &str = "ui.editor.autoCloseBrackets";

/// Allowed editor font sizes, in pixels.
pub const FONT_SIZES: [u8; 5] = [11, 12, 13, 14, 16];
/// Allowed editor tab widths, in spaces.
pub const TAB_SIZES: [u8; 2] = [2, 4];

/// How code editors look and behave (ADR-0016). Rust only stores these;
/// the webview applies them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EditorSettings {
    pub font_size: u8,
    pub tab_size: u8,
    pub word_wrap: bool,
    pub auto_pretty: bool,
    pub auto_close_brackets: bool,
}

impl Default for EditorSettings {
    fn default() -> Self {
        Self {
            font_size: 12,
            tab_size: 2,
            word_wrap: false,
            auto_pretty: true,
            auto_close_brackets: true,
        }
    }
}

/// Interface settings, kept apart from [`HttpSettings`] so a change never
/// rebuilds the HTTP client.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UiSettings {
    pub theme: Theme,
    pub editor: EditorSettings,
}

impl UiSettings {
    /// Checks the values serde cannot express (`details.field` names it).
    pub fn validate(&self) -> Result<(), AppError> {
        if !FONT_SIZES.contains(&self.editor.font_size) {
            return Err(AppError::validation(
                "editor.fontSize",
                "Unsupported font size.",
            ));
        }
        if !TAB_SIZES.contains(&self.editor.tab_size) {
            return Err(AppError::validation(
                "editor.tabSize",
                "Unsupported tab width.",
            ));
        }
        Ok(())
    }
}

/// `app_settings` key for [`DataSettings::history_limit`].
pub const KEY_HISTORY_LIMIT: &str = "history.limit";
/// Allowed history limits; `0` records nothing.
pub const HISTORY_LIMITS: [u32; 4] = [0, 100, 500, 1000];
/// The default history limit (ADR-0009, ADR-0016).
pub const DEFAULT_HISTORY_LIMIT: u32 = 500;

/// Local data settings (ADR-0016).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DataSettings {
    /// Newest history entries kept; `0` = do not record history.
    pub history_limit: u32,
}

impl Default for DataSettings {
    fn default() -> Self {
        Self {
            history_limit: DEFAULT_HISTORY_LIMIT,
        }
    }
}

impl DataSettings {
    pub fn validate(&self) -> Result<(), AppError> {
        if HISTORY_LIMITS.contains(&self.history_limit) {
            Ok(())
        } else {
            Err(AppError::validation(
                "historyLimit",
                "Unsupported history limit.",
            ))
        }
    }
}

/// `app_settings` keys of [`UpdateSettings`] (ADR-0022).
pub const KEY_UPDATE_AUTO_CHECK: &str = "update.autoCheck";
pub const KEY_UPDATE_LAST_CHECKED_AT: &str = "update.lastCheckedAt";
pub const KEY_UPDATE_LAST_NOTIFIED_VERSION: &str = "update.lastNotifiedVersion";

/// The update check settings (ADR-0022), shared by every workspace.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateSettings {
    /// `None` until the user has been asked.
    pub auto_check: Option<bool>,
    /// When the last automatic check ran (ISO 8601).
    pub last_checked_at: Option<String>,
    /// The newest version already notified, so it is announced once.
    pub last_notified_version: Option<String>,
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
            let settings = UiSettings {
                theme,
                ..UiSettings::default()
            };
            let value = serde_json::to_value(settings).unwrap();
            assert_eq!(value["theme"], json!(text));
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

    #[test]
    fn ui_settings_have_editor_defaults_and_validate_choices() {
        let settings = UiSettings::default();
        assert_eq!(
            serde_json::to_value(settings).unwrap(),
            json!({
                "theme": "system",
                "editor": {
                    "fontSize": 12, "tabSize": 2, "wordWrap": false,
                    "autoPretty": true, "autoCloseBrackets": true
                }
            })
        );
        assert!(settings.validate().is_ok());

        let mut bad = settings;
        bad.editor.font_size = 15;
        assert_eq!(
            bad.validate().unwrap_err().details.unwrap()["field"],
            json!("editor.fontSize")
        );
        let mut bad = settings;
        bad.editor.tab_size = 8;
        assert_eq!(
            bad.validate().unwrap_err().details.unwrap()["field"],
            json!("editor.tabSize")
        );
        let no_editor = json!({ "theme": "dark" });
        assert!(serde_json::from_value::<UiSettings>(no_editor).is_err());
    }

    #[test]
    fn data_settings_accept_only_the_offered_limits() {
        assert_eq!(DataSettings::default().history_limit, 500);
        for limit in HISTORY_LIMITS {
            assert!(
                DataSettings {
                    history_limit: limit
                }
                .validate()
                .is_ok()
            );
        }
        let error = DataSettings { history_limit: 50 }.validate().unwrap_err();
        assert_eq!(error.code, ErrorCode::Validation);
        assert_eq!(error.details.unwrap()["field"], json!("historyLimit"));
        assert_eq!(
            serde_json::to_value(DataSettings::default()).unwrap(),
            json!({ "historyLimit": 500 })
        );
    }
}
