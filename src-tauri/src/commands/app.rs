//! App-level commands.

use serde::Deserialize;

use crate::error::{AppError, ErrorCode};
use crate::models::app::AppInfo;

/// `app_info`: product name and version of the running app.
#[tauri::command]
pub fn app_info(app: tauri::AppHandle) -> Result<AppInfo, AppError> {
    Ok(AppInfo::from_package_info(app.package_info()))
}

const REPOSITORY_URL: &str = "https://github.com/ahmetkaraaslanoglu/banqeer";

/// A fixed project page; the webview names one, never a URL.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AppLink {
    Repository,
    Issues,
    License,
    /// The latest release (downloads), for the update check (ADR-0022).
    Releases,
}

impl AppLink {
    /// The page's address.
    pub fn url(self) -> String {
        match self {
            Self::Repository => REPOSITORY_URL.to_owned(),
            Self::Issues => format!("{REPOSITORY_URL}/issues"),
            Self::License => format!("{REPOSITORY_URL}/blob/HEAD/LICENSE"),
            Self::Releases => format!("{REPOSITORY_URL}/releases/latest"),
        }
    }
}

/// `app_open_link`: opens a project page in the default browser, from Rust
/// (the webview has no opener permission and cannot open other addresses).
#[tauri::command]
pub fn app_open_link(link: AppLink) -> Result<(), AppError> {
    tauri_plugin_opener::open_url(link.url(), None::<&str>)
        .map_err(|_| AppError::new(ErrorCode::Io, "The page could not be opened."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_point_to_the_repository() {
        assert_eq!(
            AppLink::Repository.url(),
            "https://github.com/ahmetkaraaslanoglu/banqeer"
        );
        assert_eq!(
            AppLink::Issues.url(),
            "https://github.com/ahmetkaraaslanoglu/banqeer/issues"
        );
        assert!(AppLink::License.url().ends_with("/LICENSE"));
        assert!(AppLink::Releases.url().ends_with("/releases/latest"));
    }

    #[test]
    fn link_names_are_camel_case_and_closed() {
        let link: AppLink = serde_json::from_str("\"issues\"").unwrap();
        assert_eq!(link, AppLink::Issues);
        assert!(serde_json::from_str::<AppLink>("\"https://example.com\"").is_err());
    }
}
