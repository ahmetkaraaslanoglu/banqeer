//! Request draft types shared by `http_execute`, collections, history, tabs,
//! and the codecs (`ipc-contracts.md#shared-types`).
//!
//! Drafts and auth values can contain secrets (ADR-0008): never log them or
//! print their `Debug` output.

use std::fmt;

use serde::{Deserialize, Serialize};

/// HTTP method, serialized in upper case (`"GET"`, ...).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum HttpMethod {
    #[default]
    Get,
    Post,
    Put,
    Patch,
    Delete,
    Head,
    Options,
}

impl HttpMethod {
    /// Every method, in contract order.
    pub const ALL: [HttpMethod; 7] = [
        HttpMethod::Get,
        HttpMethod::Post,
        HttpMethod::Put,
        HttpMethod::Patch,
        HttpMethod::Delete,
        HttpMethod::Head,
        HttpMethod::Options,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            HttpMethod::Get => "GET",
            HttpMethod::Post => "POST",
            HttpMethod::Put => "PUT",
            HttpMethod::Patch => "PATCH",
            HttpMethod::Delete => "DELETE",
            HttpMethod::Head => "HEAD",
            HttpMethod::Options => "OPTIONS",
        }
    }
}

impl fmt::Display for HttpMethod {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// One editable row (query parameter, header, form field).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KeyValue {
    pub key: String,
    pub value: String,
    pub enabled: bool,
}

/// Request body, tagged by `type`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum RequestBody {
    /// A struct variant (not a unit variant) so that unknown fields are
    /// rejected like in every other variant.
    None {},
    Json {
        text: String,
    },
    Raw {
        text: String,
        content_type: String,
    },
    FormUrlEncoded {
        fields: Vec<KeyValue>,
    },
    Multipart {
        parts: Vec<MultipartPart>,
    },
    /// `file_path` is `null` until the user picks a file.
    Binary {
        file_path: Option<String>,
    },
}

impl Default for RequestBody {
    fn default() -> Self {
        RequestBody::None {}
    }
}

/// One `multipart/form-data` part, tagged by `kind`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum MultipartPart {
    Text {
        key: String,
        value: String,
        enabled: bool,
    },
    File {
        key: String,
        file_path: String,
        enabled: bool,
    },
}

/// Where an API key is sent.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ApiKeyLocation {
    Header,
    Query,
}

/// Request-level authentication, tagged by `type` (ADR-0006).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Auth {
    /// A struct variant so that unknown fields are rejected (see
    /// [`RequestBody::None`]).
    None {},
    Basic {
        username: String,
        password: String,
    },
    Bearer {
        token: String,
    },
    ApiKey {
        key: String,
        value: String,
        /// Serialized as `in` (a Rust keyword).
        #[serde(rename = "in")]
        location: ApiKeyLocation,
    },
}

impl Default for Auth {
    fn default() -> Self {
        Auth::None {}
    }
}

/// The editable request: what a tab holds and what `http_execute` receives.
/// `url` excludes the query string; `params` is the source of truth.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RequestDraft {
    pub method: HttpMethod,
    pub url: String,
    pub params: Vec<KeyValue>,
    pub headers: Vec<KeyValue>,
    pub body: RequestBody,
    pub auth: Auth,
    /// Markdown documentation of the request (ADR-0020); never sent. Left
    /// out of the JSON when `None`, so drafts without one keep their v1.1
    /// shape (collection files, history, tab sessions).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn kv(key: &str, value: &str) -> KeyValue {
        KeyValue {
            key: key.to_owned(),
            value: value.to_owned(),
            enabled: true,
        }
    }

    fn round_trip<T>(value: &T, expected: Value)
    where
        T: Serialize + for<'de> Deserialize<'de> + PartialEq + fmt::Debug,
    {
        let json = serde_json::to_value(value).unwrap();
        assert_eq!(json, expected);
        let back: T = serde_json::from_value(json).unwrap();
        assert_eq!(&back, value);
    }

    #[test]
    fn methods_serialize_in_upper_case() {
        for method in HttpMethod::ALL {
            assert_eq!(
                serde_json::to_value(method).unwrap(),
                json!(method.as_str())
            );
            assert_eq!(method.to_string(), method.as_str());
            let back: HttpMethod = serde_json::from_value(json!(method.as_str())).unwrap();
            assert_eq!(back, method);
        }
    }

    #[test]
    fn rejects_lower_case_and_unknown_methods() {
        for value in [json!("get"), json!("Get"), json!("TRACE")] {
            assert!(serde_json::from_value::<HttpMethod>(value).is_err());
        }
    }

    #[test]
    fn body_variants_round_trip() {
        round_trip(&RequestBody::None {}, json!({ "type": "none" }));
        round_trip(
            &RequestBody::Json { text: "{}".into() },
            json!({ "type": "json", "text": "{}" }),
        );
        round_trip(
            &RequestBody::Raw {
                text: "hi".into(),
                content_type: "text/plain".into(),
            },
            json!({ "type": "raw", "text": "hi", "contentType": "text/plain" }),
        );
        round_trip(
            &RequestBody::FormUrlEncoded {
                fields: vec![kv("a", "1")],
            },
            json!({
                "type": "formUrlEncoded",
                "fields": [{ "key": "a", "value": "1", "enabled": true }]
            }),
        );
        round_trip(
            &RequestBody::Multipart {
                parts: vec![
                    MultipartPart::Text {
                        key: "name".into(),
                        value: "x".into(),
                        enabled: true,
                    },
                    MultipartPart::File {
                        key: "upload".into(),
                        file_path: "/tmp/a.png".into(),
                        enabled: false,
                    },
                ],
            },
            json!({
                "type": "multipart",
                "parts": [
                    { "kind": "text", "key": "name", "value": "x", "enabled": true },
                    { "kind": "file", "key": "upload", "filePath": "/tmp/a.png", "enabled": false }
                ]
            }),
        );
        round_trip(
            &RequestBody::Binary { file_path: None },
            json!({ "type": "binary", "filePath": null }),
        );
        round_trip(
            &RequestBody::Binary {
                file_path: Some("/tmp/a.bin".into()),
            },
            json!({ "type": "binary", "filePath": "/tmp/a.bin" }),
        );
    }

    #[test]
    fn auth_variants_round_trip() {
        round_trip(&Auth::None {}, json!({ "type": "none" }));
        round_trip(
            &Auth::Basic {
                username: "u".into(),
                password: "p".into(),
            },
            json!({ "type": "basic", "username": "u", "password": "p" }),
        );
        round_trip(
            &Auth::Bearer { token: "t".into() },
            json!({ "type": "bearer", "token": "t" }),
        );
        round_trip(
            &Auth::ApiKey {
                key: "X-Key".into(),
                value: "v".into(),
                location: ApiKeyLocation::Header,
            },
            json!({ "type": "apiKey", "key": "X-Key", "value": "v", "in": "header" }),
        );
        round_trip(
            &Auth::ApiKey {
                key: "k".into(),
                value: "v".into(),
                location: ApiKeyLocation::Query,
            },
            json!({ "type": "apiKey", "key": "k", "value": "v", "in": "query" }),
        );
    }

    #[test]
    fn default_draft_json() {
        round_trip(
            &RequestDraft::default(),
            json!({
                "method": "GET",
                "url": "",
                "params": [],
                "headers": [],
                "body": { "type": "none" },
                "auth": { "type": "none" }
            }),
        );
    }

    #[test]
    fn rejects_unknown_fields() {
        let cases = [
            serde_json::from_value::<KeyValue>(
                json!({ "key": "a", "value": "b", "enabled": true, "x": 1 }),
            )
            .is_err(),
            serde_json::from_value::<RequestBody>(json!({ "type": "none", "x": 1 })).is_err(),
            serde_json::from_value::<RequestBody>(json!({ "type": "json", "text": "", "x": 1 }))
                .is_err(),
            serde_json::from_value::<MultipartPart>(
                json!({ "kind": "text", "key": "a", "value": "b", "enabled": true, "x": 1 }),
            )
            .is_err(),
            serde_json::from_value::<Auth>(json!({ "type": "none", "x": 1 })).is_err(),
            serde_json::from_value::<Auth>(json!({ "type": "bearer", "token": "t", "x": 1 }))
                .is_err(),
            serde_json::from_value::<Auth>(
                json!({ "type": "apiKey", "key": "k", "value": "v", "location": "header" }),
            )
            .is_err(),
        ];
        assert!(cases.iter().all(|rejected| *rejected), "{cases:?}");

        let mut draft = serde_json::to_value(RequestDraft::default()).unwrap();
        draft["extra"] = json!(true);
        assert!(serde_json::from_value::<RequestDraft>(draft).is_err());
    }

    #[test]
    fn rejects_unknown_tags_and_invalid_values() {
        assert!(serde_json::from_value::<RequestBody>(json!({ "type": "graphql" })).is_err());
        assert!(serde_json::from_value::<RequestBody>(json!({ "text": "" })).is_err());
        assert!(
            serde_json::from_value::<MultipartPart>(
                json!({ "kind": "blob", "key": "a", "enabled": true })
            )
            .is_err()
        );
        assert!(
            serde_json::from_value::<MultipartPart>(
                json!({ "kind": "file", "key": "a", "filePath": null, "enabled": true })
            )
            .is_err()
        );
        assert!(serde_json::from_value::<Auth>(json!({ "type": "digest" })).is_err());
        assert!(
            serde_json::from_value::<Auth>(
                json!({ "type": "apiKey", "key": "k", "value": "v", "in": "cookie" })
            )
            .is_err()
        );
    }
}
