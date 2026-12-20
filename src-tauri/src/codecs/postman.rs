//! Postman Collection v2.1 (and v2.0) import and export (ADR-0018).
//!
//! Converts between Postman JSON and the banqeer collection-file model, so
//! import and export reuse the native paths. Postman files are loosely
//! shaped, so they are read as `serde_json::Value`. Saved drafts can
//! contain secrets (ADR-0008): never log these values, and messages never
//! quote the file.

use std::collections::BTreeMap;

use serde_json::{Map, Value, json};

use crate::codecs::collection::{
    FileCollection, FileExample, FileFolder, FileRequest, MAX_FOLDER_DEPTH,
};
use crate::error::{AppError, ErrorCode};
use crate::models::collection::normalize_description;
use crate::models::http::ResponseHeader;
use crate::models::request::{
    ApiKeyLocation, Auth, HttpMethod, KeyValue, MultipartPart, RequestBody, RequestDraft,
};

/// `info.schema` written on export.
pub const SCHEMA_V2_1: &str =
    "https://schema.getpostman.com/json/collection/v2.1.0/collection.json";

/// Name used when the file has none.
const FALLBACK_NAME: &str = "Imported collection";

fn not_postman() -> AppError {
    AppError::new(
        ErrorCode::Parse,
        "The file is not a Postman collection (v2.0 or v2.1).",
    )
}

fn too_deep() -> AppError {
    AppError::new(
        ErrorCode::Parse,
        "The collection file is too deeply nested.",
    )
}

/// A decoded Postman collection and notes about what was skipped.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostmanDecoded {
    pub collection: FileCollection,
    /// Human-readable notes ("3 scripts"), never quoting the file.
    pub warnings: Vec<String>,
}

/// What import skipped, counted.
#[derive(Default)]
struct Skipped {
    scripts: usize,
    variables: usize,
    graphql: usize,
    methods: usize,
    /// Unsupported auth type → number of requests that used it.
    auth: BTreeMap<String, usize>,
}

fn plural(count: usize, one: &str, many: &str) -> String {
    format!("{count} {}", if count == 1 { one } else { many })
}

impl Skipped {
    fn warnings(&self) -> Vec<String> {
        let mut notes = Vec::new();
        if self.scripts > 0 {
            notes.push(plural(self.scripts, "script", "scripts"));
        }
        if self.variables > 0 {
            notes.push(plural(
                self.variables,
                "collection variable",
                "collection variables",
            ));
        }
        if self.graphql > 0 {
            notes.push(plural(self.graphql, "GraphQL body", "GraphQL bodies"));
        }
        if self.methods > 0 {
            notes.push(format!(
                "{} (sent as GET)",
                plural(
                    self.methods,
                    "request with an unsupported method",
                    "requests with an unsupported method"
                )
            ));
        }
        if !self.auth.is_empty() {
            let count: usize = self.auth.values().sum();
            let types: Vec<&str> = self.auth.keys().map(String::as_str).collect();
            notes.push(format!(
                "{} ({})",
                plural(
                    count,
                    "request with unsupported auth",
                    "requests with unsupported auth"
                ),
                types.join(", ")
            ));
        }
        notes
    }
}

/// Auth as written on a Postman item.
enum ItemAuth {
    /// No `auth`, or `type: inherit`: use the parent's.
    Inherit,
    Set(Auth),
}

/// Reads a Postman collection file.
pub fn decode(bytes: &[u8]) -> Result<PostmanDecoded, AppError> {
    let value: Value = serde_json::from_slice(bytes).map_err(|_| not_postman())?;
    let root = value.as_object().ok_or_else(not_postman)?;
    let info = root
        .get("info")
        .and_then(Value::as_object)
        .ok_or_else(not_postman)?;
    let schema = info.get("schema").and_then(Value::as_str).unwrap_or("");
    let items = root
        .get("item")
        .and_then(Value::as_array)
        .ok_or_else(not_postman)?;
    if !schema.is_empty() && !schema.contains("/collection/v2") {
        return Err(not_postman());
    }

    let mut skipped = Skipped::default();
    count_scripts(root.get("event"), &mut skipped);
    skipped.variables += root
        .get("variable")
        .and_then(Value::as_array)
        .map_or(0, Vec::len);

    let name = info
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or(FALLBACK_NAME)
        .to_owned();
    let description = normalize_description(description_text(info.get("description")).as_deref());

    let collection_auth = match item_auth(root.get("auth"), &mut skipped) {
        ItemAuth::Inherit => Auth::None {},
        ItemAuth::Set(auth) => auth,
    };
    let (folders, requests) = read_items(items, &collection_auth, 1, &mut skipped)?;

    Ok(PostmanDecoded {
        collection: FileCollection {
            name,
            description,
            folders,
            requests,
        },
        warnings: skipped.warnings(),
    })
}

fn read_items(
    items: &[Value],
    inherited: &Auth,
    depth: usize,
    skipped: &mut Skipped,
) -> Result<(Vec<FileFolder>, Vec<FileRequest>), AppError> {
    let mut folders = Vec::new();
    let mut requests = Vec::new();
    for item in items {
        let Some(item) = item.as_object() else {
            continue;
        };
        count_scripts(item.get("event"), skipped);
        if let Some(children) = item.get("item").and_then(Value::as_array) {
            if depth > MAX_FOLDER_DEPTH {
                return Err(too_deep());
            }
            let auth = match item_auth(item.get("auth"), skipped) {
                ItemAuth::Inherit => inherited.clone(),
                ItemAuth::Set(auth) => auth,
            };
            let (sub_folders, sub_requests) = read_items(children, &auth, depth + 1, skipped)?;
            folders.push(FileFolder {
                name: item_name(item, "Folder"),
                folders: sub_folders,
                requests: sub_requests,
                description: description_text(item.get("description")),
            });
        } else if let Some(request) = item.get("request") {
            requests.push(FileRequest {
                name: item_name(item, "Request"),
                request: read_request(request, inherited, skipped),
                examples: item
                    .get("response")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_object)
                    .map(read_response)
                    .collect(),
            });
        }
    }
    Ok((folders, requests))
}

fn item_name(item: &Map<String, Value>, fallback: &str) -> String {
    item.get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or(fallback)
        .to_owned()
}

fn description_text(value: Option<&Value>) -> Option<String> {
    let text = match value? {
        Value::String(text) => text.as_str(),
        Value::Object(object) => object.get("content").and_then(Value::as_str)?,
        _ => return None,
    };
    let trimmed = text.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_owned())
}

fn count_scripts(events: Option<&Value>, skipped: &mut Skipped) {
    let Some(events) = events.and_then(Value::as_array) else {
        return;
    };
    for event in events {
        let exec = event.pointer("/script/exec");
        let has_code = match exec {
            Some(Value::Array(lines)) => lines
                .iter()
                .any(|line| line.as_str().is_some_and(|line| !line.trim().is_empty())),
            Some(Value::String(code)) => !code.trim().is_empty(),
            _ => false,
        };
        if has_code {
            skipped.scripts += 1;
        }
    }
}

fn read_request(value: &Value, inherited: &Auth, skipped: &mut Skipped) -> RequestDraft {
    // A request may be just its URL.
    if let Some(url) = value.as_str() {
        let (url, params) = split_query(url);
        return RequestDraft {
            url,
            params,
            auth: inherited.clone(),
            ..RequestDraft::default()
        };
    }
    let Some(request) = value.as_object() else {
        return RequestDraft {
            auth: inherited.clone(),
            ..RequestDraft::default()
        };
    };
    let description = description_text(request.get("description"));

    let method = match request.get("method").and_then(Value::as_str) {
        None => HttpMethod::Get,
        Some(name) => HttpMethod::ALL
            .into_iter()
            .find(|method| method.as_str().eq_ignore_ascii_case(name.trim()))
            .unwrap_or_else(|| {
                skipped.methods += 1;
                HttpMethod::Get
            }),
    };
    let (url, params) = read_url(request.get("url"));
    let headers = read_headers(request.get("header"));
    let body = read_body(request.get("body"), skipped);
    let auth = match item_auth(request.get("auth"), skipped) {
        ItemAuth::Inherit => inherited.clone(),
        ItemAuth::Set(auth) => auth,
    };

    RequestDraft {
        method,
        url,
        params,
        headers,
        body,
        auth,
        description,
    }
}

/// A saved Postman response as an example.
fn read_response(response: &Map<String, Value>) -> FileExample {
    let headers: Vec<ResponseHeader> = key_values(response.get("header"))
        .into_iter()
        .map(|row| ResponseHeader {
            key: row.key,
            value: row.value,
        })
        .collect();
    let content_type = headers
        .iter()
        .find(|header| header.key.eq_ignore_ascii_case("content-type"))
        .map(|header| header.value.clone());
    let status_text = response
        .get("status")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_owned);
    FileExample {
        name: item_name(response, "Example"),
        status_code: response
            .get("code")
            .and_then(Value::as_u64)
            .and_then(|code| u16::try_from(code).ok())
            .unwrap_or(200),
        status_text,
        headers,
        content_type,
        body: text_of(response.get("body")),
    }
}

fn text_of(value: Option<&Value>) -> String {
    match value {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Number(number)) => number.to_string(),
        Some(Value::Bool(flag)) => flag.to_string(),
        _ => String::new(),
    }
}

fn disabled(row: &Map<String, Value>) -> bool {
    row.get("disabled")
        .and_then(Value::as_bool)
        .unwrap_or(false)
}

/// `key` / `value` / `disabled` rows.
fn key_values(rows: Option<&Value>) -> Vec<KeyValue> {
    rows.and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_object)
        .filter(|row| row.get("key").is_some())
        .map(|row| KeyValue {
            key: text_of(row.get("key")),
            value: text_of(row.get("value")),
            enabled: !disabled(row),
        })
        .collect()
}

/// Splits `raw` at the first `?` into the URL and its query parameters, kept
/// as written (not decoded). A `#fragment` is dropped.
fn split_query(raw: &str) -> (String, Vec<KeyValue>) {
    let raw = raw.trim();
    let raw = raw.split_once('#').map_or(raw, |(before, _)| before);
    let Some((url, query)) = raw.split_once('?') else {
        return (raw.to_owned(), Vec::new());
    };
    let params = query
        .split('&')
        .filter(|pair| !pair.is_empty())
        .map(|pair| {
            let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
            KeyValue {
                key: key.to_owned(),
                value: value.to_owned(),
                enabled: true,
            }
        })
        .collect();
    (url.to_owned(), params)
}

fn read_url(value: Option<&Value>) -> (String, Vec<KeyValue>) {
    match value {
        Some(Value::String(raw)) => split_query(raw),
        Some(Value::Object(url)) => {
            let raw = match url.get("raw").and_then(Value::as_str) {
                Some(raw) => raw.to_owned(),
                None => build_raw(url),
            };
            let (base, from_raw) = split_query(&raw);
            // The `query` list also holds disabled parameters.
            let params = if url.get("query").is_some_and(Value::is_array) {
                key_values(url.get("query"))
            } else {
                from_raw
            };
            (base, params)
        }
        _ => (String::new(), Vec::new()),
    }
}

/// A URL from Postman's parts, when `raw` is missing.
fn build_raw(url: &Map<String, Value>) -> String {
    let join = |value: Option<&Value>, separator: &str| match value {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Array(parts)) => parts
            .iter()
            .map(|part| match part {
                Value::String(text) => text.clone(),
                Value::Object(object) => text_of(object.get("value")),
                _ => String::new(),
            })
            .collect::<Vec<_>>()
            .join(separator),
        _ => String::new(),
    };
    let mut raw = String::new();
    if let Some(protocol) = url.get("protocol").and_then(Value::as_str) {
        raw.push_str(protocol);
        raw.push_str("://");
    }
    raw.push_str(&join(url.get("host"), "."));
    if let Some(port) = url.get("port").and_then(Value::as_str) {
        raw.push(':');
        raw.push_str(port);
    }
    let path = join(url.get("path"), "/");
    if !path.is_empty() {
        if !path.starts_with('/') {
            raw.push('/');
        }
        raw.push_str(&path);
    }
    raw
}

fn read_headers(value: Option<&Value>) -> Vec<KeyValue> {
    match value {
        // A header block as one string: "Name: value" per line.
        Some(Value::String(block)) => block
            .lines()
            .filter_map(|line| line.split_once(':'))
            .map(|(key, value)| KeyValue {
                key: key.trim().to_owned(),
                value: value.trim().to_owned(),
                enabled: true,
            })
            .filter(|row| !row.key.is_empty())
            .collect(),
        other => key_values(other),
    }
}

fn content_type_for(language: &str) -> &'static str {
    match language {
        "xml" => "application/xml",
        "html" => "text/html",
        "javascript" => "application/javascript",
        _ => "text/plain",
    }
}

fn read_body(value: Option<&Value>, skipped: &mut Skipped) -> RequestBody {
    let Some(body) = value.and_then(Value::as_object) else {
        return RequestBody::None {};
    };
    if body.get("disabled").and_then(Value::as_bool) == Some(true) {
        return RequestBody::None {};
    }
    match body.get("mode").and_then(Value::as_str) {
        Some("raw") => {
            let text = text_of(body.get("raw"));
            let language = body
                .get("options")
                .and_then(|options| options.pointer("/raw/language"))
                .and_then(Value::as_str)
                .unwrap_or("text");
            if language == "json" {
                RequestBody::Json { text }
            } else {
                RequestBody::Raw {
                    text,
                    content_type: content_type_for(language).to_owned(),
                }
            }
        }
        Some("urlencoded") => RequestBody::FormUrlEncoded {
            fields: key_values(body.get("urlencoded")),
        },
        Some("formdata") => RequestBody::Multipart {
            parts: body
                .get("formdata")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_object)
                .map(|row| {
                    let key = text_of(row.get("key"));
                    let enabled = !disabled(row);
                    if row.get("type").and_then(Value::as_str) == Some("file") {
                        let file_path = match row.get("src") {
                            Some(Value::Array(sources)) => text_of(sources.first()),
                            other => text_of(other),
                        };
                        MultipartPart::File {
                            key,
                            file_path,
                            enabled,
                        }
                    } else {
                        MultipartPart::Text {
                            key,
                            value: text_of(row.get("value")),
                            enabled,
                        }
                    }
                })
                .collect(),
        },
        Some("file") => RequestBody::Binary {
            file_path: body
                .get("file")
                .and_then(|file| file.get("src"))
                .and_then(Value::as_str)
                .filter(|path| !path.is_empty())
                .map(str::to_owned),
        },
        Some("graphql") => {
            skipped.graphql += 1;
            RequestBody::None {}
        }
        _ => RequestBody::None {},
    }
}

/// A value from an auth block: v2.1 lists `{ key, value }` rows, v2.0 uses
/// an object.
fn auth_param(block: Option<&Value>, name: &str) -> Option<String> {
    match block? {
        Value::Array(rows) => rows
            .iter()
            .filter_map(Value::as_object)
            .find(|row| row.get("key").and_then(Value::as_str) == Some(name))
            .map(|row| text_of(row.get("value"))),
        Value::Object(object) => object.get(name).map(|value| text_of(Some(value))),
        _ => None,
    }
}

fn item_auth(value: Option<&Value>, skipped: &mut Skipped) -> ItemAuth {
    let Some(auth) = value.and_then(Value::as_object) else {
        return ItemAuth::Inherit;
    };
    let kind = auth
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or("inherit");
    let param = |name: &str| auth_param(auth.get(kind), name).unwrap_or_default();
    match kind {
        "inherit" => ItemAuth::Inherit,
        "noauth" => ItemAuth::Set(Auth::None {}),
        "basic" => ItemAuth::Set(Auth::Basic {
            username: param("username"),
            password: param("password"),
        }),
        "bearer" => ItemAuth::Set(Auth::Bearer {
            token: param("token"),
        }),
        "apikey" => {
            let key = param("key");
            ItemAuth::Set(Auth::ApiKey {
                key: if key.is_empty() {
                    "X-API-Key".to_owned()
                } else {
                    key
                },
                value: param("value"),
                location: if param("in") == "query" {
                    ApiKeyLocation::Query
                } else {
                    ApiKeyLocation::Header
                },
            })
        }
        other => {
            *skipped.auth.entry(other.to_owned()).or_default() += 1;
            ItemAuth::Set(Auth::None {})
        }
    }
}

// ---------------------------------------------------------------- export

fn row(key: &str, value: &str, enabled: bool) -> Value {
    let mut object = Map::new();
    object.insert("key".into(), Value::String(key.to_owned()));
    object.insert("value".into(), Value::String(value.to_owned()));
    if !enabled {
        object.insert("disabled".into(), Value::Bool(true));
    }
    Value::Object(object)
}

fn rows(values: &[KeyValue]) -> Vec<Value> {
    values
        .iter()
        .map(|kv| row(&kv.key, &kv.value, kv.enabled))
        .collect()
}

fn raw_url(draft: &RequestDraft) -> String {
    let query: Vec<String> = draft
        .params
        .iter()
        .filter(|param| param.enabled)
        .map(|param| {
            if param.value.is_empty() {
                param.key.clone()
            } else {
                format!("{}={}", param.key, param.value)
            }
        })
        .collect();
    if query.is_empty() {
        draft.url.clone()
    } else {
        format!("{}?{}", draft.url, query.join("&"))
    }
}

fn language_for(content_type: &str) -> Option<&'static str> {
    match content_type {
        "text/plain" => Some("text"),
        "application/xml" | "text/xml" => Some("xml"),
        "text/html" => Some("html"),
        "application/javascript" | "text/javascript" => Some("javascript"),
        _ => None,
    }
}

fn has_header(headers: &[Value], name: &str) -> bool {
    headers.iter().any(|header| {
        header
            .get("key")
            .and_then(Value::as_str)
            .is_some_and(|key| key.eq_ignore_ascii_case(name))
    })
}

fn auth_rows(pairs: &[(&str, &str)]) -> Value {
    Value::Array(
        pairs
            .iter()
            .map(|(key, value)| json!({ "key": key, "value": value, "type": "string" }))
            .collect(),
    )
}

fn write_auth(auth: &Auth) -> Value {
    match auth {
        Auth::None {} => json!({ "type": "noauth" }),
        Auth::Basic { username, password } => json!({
            "type": "basic",
            "basic": auth_rows(&[("username", username), ("password", password)]),
        }),
        Auth::Bearer { token } => json!({
            "type": "bearer",
            "bearer": auth_rows(&[("token", token)]),
        }),
        Auth::ApiKey {
            key,
            value,
            location,
        } => {
            let place = match location {
                ApiKeyLocation::Header => "header",
                ApiKeyLocation::Query => "query",
            };
            json!({
                "type": "apikey",
                "apikey": auth_rows(&[("key", key), ("value", value), ("in", place)]),
            })
        }
    }
}

fn write_request(request: &FileRequest) -> Value {
    let draft = &request.request;
    let mut headers = rows(&draft.headers);
    let mut out = Map::new();
    out.insert("method".into(), json!(draft.method.as_str()));

    let body = match &draft.body {
        RequestBody::None {} => None,
        RequestBody::Json { text } => Some(json!({
            "mode": "raw",
            "raw": text,
            "options": { "raw": { "language": "json" } },
        })),
        RequestBody::Raw { text, content_type } => {
            let language = language_for(content_type).unwrap_or_else(|| {
                if !has_header(&headers, "content-type") {
                    headers.push(row("Content-Type", content_type, true));
                }
                "text"
            });
            Some(json!({
                "mode": "raw",
                "raw": text,
                "options": { "raw": { "language": language } },
            }))
        }
        RequestBody::FormUrlEncoded { fields } => Some(json!({
            "mode": "urlencoded",
            "urlencoded": rows(fields),
        })),
        RequestBody::Multipart { parts } => Some(json!({
            "mode": "formdata",
            "formdata": parts.iter().map(|part| {
                let (mut object, enabled) = match part {
                    MultipartPart::Text { key, value, enabled } => (
                        json!({ "key": key, "value": value, "type": "text" }),
                        *enabled,
                    ),
                    MultipartPart::File { key, file_path, enabled } => (
                        json!({ "key": key, "src": file_path, "type": "file" }),
                        *enabled,
                    ),
                };
                if !enabled {
                    object["disabled"] = Value::Bool(true);
                }
                object
            }).collect::<Vec<_>>(),
        })),
        RequestBody::Binary { file_path } => file_path.as_ref().map(|path| {
            json!({
                "mode": "file",
                "file": { "src": path },
            })
        }),
    };

    out.insert("header".into(), Value::Array(headers));
    if let Some(body) = body {
        out.insert("body".into(), body);
    }
    let mut url = Map::new();
    url.insert("raw".into(), Value::String(raw_url(draft)));
    if !draft.params.is_empty() {
        url.insert("query".into(), Value::Array(rows(&draft.params)));
    }
    out.insert("url".into(), Value::Object(url));
    out.insert("auth".into(), write_auth(&draft.auth));

    if let Some(description) = &draft.description {
        out.insert("description".into(), json!(description));
    }
    let mut item = json!({ "name": request.name, "request": Value::Object(out) });
    if !request.examples.is_empty() {
        item["response"] = Value::Array(request.examples.iter().map(write_response).collect());
    }
    item
}

/// An example as a saved Postman response.
fn write_response(example: &FileExample) -> Value {
    let json = example
        .content_type
        .as_deref()
        .is_some_and(|content_type| content_type.contains("json"));
    let mut response = json!({
        "name": example.name,
        "status": example.status_text.clone().unwrap_or_default(),
        "code": example.status_code,
        "header": example
            .headers
            .iter()
            .map(|header| json!({ "key": header.key, "value": header.value }))
            .collect::<Vec<_>>(),
        "body": example.body,
    });
    if json {
        response["_postman_previewlanguage"] = json!("json");
    }
    response
}

fn write_items(folders: &[FileFolder], requests: &[FileRequest]) -> Vec<Value> {
    folders
        .iter()
        .map(|folder| {
            let mut item = json!({
                "name": folder.name,
                "item": write_items(&folder.folders, &folder.requests),
            });
            if let Some(description) = &folder.description {
                item["description"] = json!(description);
            }
            item
        })
        .chain(requests.iter().map(write_request))
        .collect()
}

/// The collection as a pretty-printed Postman v2.1 file with a trailing
/// newline. Auth is written on every request (banqeer has no inheritance).
pub fn encode(collection: &FileCollection) -> Result<Vec<u8>, AppError> {
    let mut info = Map::new();
    info.insert("name".into(), Value::String(collection.name.clone()));
    if let Some(description) = &collection.description {
        info.insert("description".into(), Value::String(description.clone()));
    }
    info.insert("schema".into(), Value::String(SCHEMA_V2_1.to_owned()));
    let file = json!({
        "info": Value::Object(info),
        "item": write_items(&collection.folders, &collection.requests),
    });
    let mut bytes = serde_json::to_vec_pretty(&file)
        .map_err(|_| AppError::internal("Could not encode the collection."))?;
    bytes.push(b'\n');
    Ok(bytes)
}

#[cfg(test)]
#[path = "postman_tests.rs"]
mod tests;
