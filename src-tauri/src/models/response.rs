//! `response_save_body` output (`ipc-contracts.md#response-files`).

use serde::{Deserialize, Serialize};

/// Where a response body was saved and how many bytes were written.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SavedBody {
    pub saved_path: String,
    pub bytes_written: u64,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn serializes_in_camel_case() {
        let saved = SavedBody {
            saved_path: "/tmp/a.json".into(),
            bytes_written: 3,
        };
        let value = serde_json::to_value(&saved).unwrap();
        assert_eq!(
            value,
            json!({ "savedPath": "/tmp/a.json", "bytesWritten": 3 })
        );
        assert!(
            serde_json::from_value::<SavedBody>(
                json!({ "savedPath": "a", "bytesWritten": 1, "x": 1 })
            )
            .is_err()
        );
    }
}
