//! Environment and environment group types (`ipc-contracts.md#shared-types`),
//! returned by `environment_list` / `environment_save` and the
//! `environment_group_*` commands (ADR-0014).
//!
//! Variable values can be secrets (ADR-0008): never log these types or print
//! their `Debug` output. Validation messages never contain names, keys, or
//! values.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::error::AppError;
use crate::variables::is_valid_name;

/// One key/value pair of an environment. `id` is `null` for a new variable.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EnvironmentVariable {
    pub id: Option<String>,
    pub key: String,
    pub value: String,
    /// Masked in the UI; does not change resolution.
    pub is_secret: bool,
    pub enabled: bool,
}

/// An environment with its variables. `id` is `null` for a new environment.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Environment {
    pub id: Option<String>,
    /// The group whose variables this environment inherits; `null` = none.
    pub group_id: Option<String>,
    pub name: String,
    /// Ignored on save; changed only by `environment_set_active`.
    pub is_active: bool,
    pub variables: Vec<EnvironmentVariable>,
}

/// A group of environments with variables its environments inherit
/// (ADR-0014). `id` is `null` for a new group.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EnvironmentGroup {
    pub id: Option<String>,
    pub name: String,
    pub variables: Vec<EnvironmentVariable>,
}

impl Environment {
    /// Checks the values serde cannot express. `details.field` names the
    /// offending field (`name`, `variables.<index>.key`, `variables.<index>.id`).
    pub fn validate(&self) -> Result<(), AppError> {
        validate_named(&self.name, &self.variables)
    }
}

impl EnvironmentGroup {
    /// The same checks as [`Environment::validate`].
    pub fn validate(&self) -> Result<(), AppError> {
        validate_named(&self.name, &self.variables)
    }
}

fn validate_named(name: &str, variables: &[EnvironmentVariable]) -> Result<(), AppError> {
    if name.trim().is_empty() {
        return Err(AppError::validation("name", "The name is required."));
    }
    let mut keys = HashSet::new();
    let mut ids = HashSet::new();
    for (index, variable) in variables.iter().enumerate() {
        if !is_valid_name(&variable.key) {
            return Err(AppError::validation(
                format!("variables.{index}.key"),
                "Variable names may only contain letters, digits, '_', '-' and '.'.",
            ));
        }
        if !keys.insert(variable.key.as_str()) {
            return Err(AppError::validation(
                format!("variables.{index}.key"),
                "Variable names must be unique in an environment.",
            ));
        }
        if let Some(id) = &variable.id
            && !ids.insert(id.as_str())
        {
            return Err(AppError::validation(
                format!("variables.{index}.id"),
                "A variable appears twice.",
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use serde_json::json;

    fn variable(id: Option<&str>, key: &str) -> EnvironmentVariable {
        EnvironmentVariable {
            id: id.map(str::to_owned),
            key: key.to_owned(),
            value: String::new(),
            is_secret: false,
            enabled: true,
        }
    }

    fn env(name: &str, variables: Vec<EnvironmentVariable>) -> Environment {
        Environment {
            id: None,
            group_id: None,
            name: name.to_owned(),
            is_active: false,
            variables,
        }
    }

    fn field(error: AppError) -> String {
        assert_eq!(error.code, ErrorCode::Validation);
        error.details.unwrap()["field"].as_str().unwrap().to_owned()
    }

    #[test]
    fn serializes_in_camel_case_and_round_trips() {
        let environment = Environment {
            id: Some("e1".into()),
            group_id: Some("g1".into()),
            name: "Dev".into(),
            is_active: true,
            variables: vec![EnvironmentVariable {
                id: None,
                key: "token".into(),
                value: "t".into(),
                is_secret: true,
                enabled: false,
            }],
        };
        let value = serde_json::to_value(&environment).unwrap();
        assert_eq!(
            value,
            json!({
                "id": "e1", "groupId": "g1", "name": "Dev", "isActive": true,
                "variables": [
                    { "id": null, "key": "token", "value": "t", "isSecret": true, "enabled": false }
                ]
            })
        );
        let back: Environment = serde_json::from_value(value).unwrap();
        assert_eq!(back, environment);
    }

    #[test]
    fn rejects_unknown_and_missing_fields() {
        let extra = json!({ "id": null, "groupId": null, "name": "a", "isActive": false, "variables": [], "x": 1 });
        assert!(serde_json::from_value::<Environment>(extra).is_err());
        let extra_var = json!({
            "id": null, "groupId": null, "name": "a", "isActive": false,
            "variables": [{ "id": null, "key": "k", "value": "", "isSecret": false, "enabled": true, "x": 1 }]
        });
        assert!(serde_json::from_value::<Environment>(extra_var).is_err());
        let missing = json!({ "id": null, "groupId": null, "name": "a", "variables": [] });
        assert!(serde_json::from_value::<Environment>(missing).is_err());
    }

    #[test]
    fn accepts_valid_input_and_empty_values() {
        let environment = env(
            " Dev ",
            vec![
                variable(Some("v1"), "base_url"),
                variable(None, "api.key-2"),
            ],
        );
        assert!(environment.validate().is_ok());
    }

    #[test]
    fn rejects_blank_names() {
        for name in ["", "   ", "\t\n"] {
            assert_eq!(field(env(name, vec![]).validate().unwrap_err()), "name");
        }
    }

    #[test]
    fn rejects_invalid_keys() {
        for key in ["", "a b", " a", "{a}", "a}"] {
            let environment = env("Dev", vec![variable(None, "ok"), variable(None, key)]);
            assert_eq!(
                field(environment.validate().unwrap_err()),
                "variables.1.key",
                "{key:?}"
            );
        }
    }

    #[test]
    fn rejects_duplicate_keys_case_sensitively() {
        let duplicate = env(
            "Dev",
            vec![
                variable(None, "a"),
                variable(None, "b"),
                variable(None, "a"),
            ],
        );
        assert_eq!(field(duplicate.validate().unwrap_err()), "variables.2.key");

        let different_case = env("Dev", vec![variable(None, "a"), variable(None, "A")]);
        assert!(different_case.validate().is_ok());
    }

    #[test]
    fn rejects_duplicate_ids() {
        let environment = env(
            "Dev",
            vec![variable(Some("v1"), "a"), variable(Some("v1"), "b")],
        );
        assert_eq!(field(environment.validate().unwrap_err()), "variables.1.id");
    }

    #[test]
    fn messages_do_not_contain_keys() {
        let error = env("Dev", vec![variable(None, "secret key")])
            .validate()
            .unwrap_err();
        assert!(!error.message.contains("secret"));
    }

    #[test]
    fn groups_serialize_and_validate_like_environments() {
        let group = EnvironmentGroup {
            id: None,
            name: "Buca".into(),
            variables: vec![variable(None, "baseUrl")],
        };
        assert_eq!(
            serde_json::to_value(&group).unwrap(),
            json!({
                "id": null, "name": "Buca",
                "variables": [
                    { "id": null, "key": "baseUrl", "value": "", "isSecret": false, "enabled": true }
                ]
            })
        );
        assert!(group.validate().is_ok());
        let extra = json!({ "id": null, "name": "a", "variables": [], "isActive": false });
        assert!(serde_json::from_value::<EnvironmentGroup>(extra).is_err());

        let blank = EnvironmentGroup {
            name: " ".into(),
            ..group.clone()
        };
        assert_eq!(field(blank.validate().unwrap_err()), "name");
        let duplicate = EnvironmentGroup {
            variables: vec![variable(None, "a"), variable(None, "a")],
            ..group
        };
        assert_eq!(field(duplicate.validate().unwrap_err()), "variables.1.key");
    }
}
