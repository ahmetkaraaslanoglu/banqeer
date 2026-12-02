//! Tab session type (`ipc-contracts.md#shared-types`), used by `tabs_load`
//! and `tabs_save`.
//!
//! Drafts can contain secrets (ADR-0008): never log these types or print
//! their `Debug` output. Validation messages never contain titles or ids.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::error::AppError;
use crate::models::request::RequestDraft;

/// Most tabs one session may hold.
pub const MAX_TABS: usize = 100;

/// One open tab.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TabState {
    pub id: String,
    /// Linked saved request; `None` for scratch tabs.
    pub request_id: Option<String>,
    pub title: String,
    /// Unsaved draft; `None` for a clean linked tab.
    pub draft: Option<RequestDraft>,
    /// Ignored by `tabs_save` (the array order is the position).
    pub position: i64,
    pub is_active: bool,
}

/// Checks a whole session before it is written. `details.field` is
/// `tabs`, `tabs.<index>.id`, or `tabs.<index>.title`.
pub fn validate_session(tabs: &[TabState]) -> Result<(), AppError> {
    if tabs.len() > MAX_TABS {
        return Err(AppError::validation("tabs", "Too many open tabs."));
    }
    let mut ids = HashSet::new();
    for (index, tab) in tabs.iter().enumerate() {
        if tab.id.is_empty() || !ids.insert(tab.id.as_str()) {
            return Err(AppError::validation(
                format!("tabs.{index}.id"),
                "Tab ids must be present and unique.",
            ));
        }
        if tab.title.trim().is_empty() {
            return Err(AppError::validation(
                format!("tabs.{index}.title"),
                "The tab title is required.",
            ));
        }
    }
    if tabs.iter().filter(|tab| tab.is_active).count() > 1 {
        return Err(AppError::validation("tabs", "Only one tab can be active."));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn tab(id: &str) -> TabState {
        TabState {
            id: id.to_owned(),
            request_id: None,
            title: "Untitled request".to_owned(),
            draft: Some(RequestDraft::default()),
            position: 0,
            is_active: false,
        }
    }

    fn field(result: Result<(), AppError>) -> String {
        let Err(error) = result else {
            panic!("expected an error");
        };
        error.details.unwrap()["field"].as_str().unwrap().to_owned()
    }

    #[test]
    fn serializes_in_camel_case() {
        let mut value = tab("t1");
        value.draft = None;
        value.is_active = true;
        assert_eq!(
            serde_json::to_value(&value).unwrap(),
            json!({
                "id": "t1", "requestId": null, "title": "Untitled request",
                "draft": null, "position": 0, "isActive": true
            })
        );
        assert!(
            serde_json::from_value::<TabState>(json!({
                "id": "t1", "requestId": null, "title": "t", "draft": null,
                "position": 0, "isActive": false, "extra": 1
            }))
            .is_err()
        );
    }

    #[test]
    fn validation_rules() {
        assert!(validate_session(&[tab("a"), tab("b")]).is_ok());
        assert!(validate_session(&[]).is_ok());
        assert_eq!(field(validate_session(&[tab("a"), tab("a")])), "tabs.1.id");
        assert_eq!(field(validate_session(&[tab("")])), "tabs.0.id");
        let mut blank = tab("b");
        blank.title = "  ".into();
        assert_eq!(field(validate_session(&[tab("a"), blank])), "tabs.1.title");
        let mut first = tab("a");
        first.is_active = true;
        let mut second = tab("b");
        second.is_active = true;
        assert_eq!(field(validate_session(&[first, second])), "tabs");
        let many: Vec<TabState> = (0..=MAX_TABS).map(|i| tab(&i.to_string())).collect();
        assert_eq!(field(validate_session(&many)), "tabs");
    }
}
