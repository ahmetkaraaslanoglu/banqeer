//! OpenAPI 3.0 / 3.1 import and OpenAPI 3.0.3 export (ADR-0019).
//!
//! Documents are read as JSON or YAML into `serde_json::Value` and mapped to
//! the banqeer collection-file model, so import and export reuse the native
//! paths. Export never writes secret values. Messages never quote the file.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use serde_json::{Map, Value, json};
use serde_yaml_ng::{Mapping, Value as Yaml};

use crate::codecs::collection::{FileCollection, FileExample, FileFolder, FileRequest};
use crate::error::{AppError, ErrorCode};
use crate::models::collection::normalize_description;
use crate::models::http::ResponseHeader;
use crate::models::request::{
    ApiKeyLocation, Auth, HttpMethod, KeyValue, MultipartPart, RequestBody, RequestDraft,
};

/// The variable import puts in front of every path.
pub const BASE_URL_VARIABLE: &str = "baseUrl";
/// The OpenAPI version export writes.
pub const EXPORT_VERSION: &str = "3.0.3";

const FALLBACK_TITLE: &str = "Imported API";
const MAX_REF_HOPS: usize = 32;
const MAX_SAMPLE_DEPTH: usize = 8;

/// Operation keys in a path item, in the order banqeer lists them.
const METHODS: [(&str, HttpMethod); 7] = [
    ("get", HttpMethod::Get),
    ("post", HttpMethod::Post),
    ("put", HttpMethod::Put),
    ("patch", HttpMethod::Patch),
    ("delete", HttpMethod::Delete),
    ("head", HttpMethod::Head),
    ("options", HttpMethod::Options),
];

fn not_openapi() -> AppError {
    AppError::new(
        ErrorCode::Parse,
        "The file is not an OpenAPI 3 document (JSON or YAML).",
    )
}

fn swagger_two() -> AppError {
    AppError::new(
        ErrorCode::Parse,
        "Swagger 2.0 files are not supported. Convert the file to OpenAPI 3 first.",
    )
}

fn plural(count: usize, one: &str, many: &str) -> String {
    format!("{count} {}", if count == 1 { one } else { many })
}

// ---------------------------------------------------------------- reading

/// Parses JSON, or else YAML (whose keys may be numbers, like response
/// codes), into a JSON value.
pub fn parse_document(bytes: &[u8]) -> Result<Value, AppError> {
    if let Ok(value) = serde_json::from_slice::<Value>(bytes) {
        return Ok(value);
    }
    let yaml: Yaml = serde_yaml_ng::from_slice(bytes).map_err(|_| not_openapi())?;
    Ok(yaml_to_json(yaml))
}

fn yaml_key(key: Yaml) -> String {
    match key {
        Yaml::String(text) => text,
        Yaml::Number(number) => number.to_string(),
        Yaml::Bool(flag) => flag.to_string(),
        Yaml::Null => "null".to_owned(),
        Yaml::Tagged(tagged) => yaml_key(tagged.value),
        other => serde_yaml_ng::to_string(&other)
            .unwrap_or_default()
            .trim()
            .to_owned(),
    }
}

fn yaml_to_json(value: Yaml) -> Value {
    match value {
        Yaml::Null => Value::Null,
        Yaml::Bool(flag) => Value::Bool(flag),
        Yaml::Number(number) => {
            if let Some(int) = number.as_i64() {
                Value::from(int)
            } else if let Some(uint) = number.as_u64() {
                Value::from(uint)
            } else {
                number
                    .as_f64()
                    .and_then(serde_json::Number::from_f64)
                    .map_or(Value::Null, Value::Number)
            }
        }
        Yaml::String(text) => Value::String(text),
        Yaml::Sequence(items) => Value::Array(items.into_iter().map(yaml_to_json).collect()),
        Yaml::Mapping(mapping) => Value::Object(
            mapping
                .into_iter()
                .map(|(key, value)| (yaml_key(key), yaml_to_json(value)))
                .collect(),
        ),
        Yaml::Tagged(tagged) => yaml_to_json(tagged.value),
    }
}

/// A decoded OpenAPI document.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpenApiDecoded {
    pub collection: FileCollection,
    /// Name of the environment to create (the API title).
    pub environment_name: String,
    /// `baseUrl` for that environment: the first server, variables filled.
    pub base_url: String,
    /// Human-readable notes ("2 callbacks"), never quoting the file.
    pub warnings: Vec<String>,
}

#[derive(Default)]
struct Skipped {
    callbacks: usize,
    webhooks: usize,
    cookie_params: usize,
    external_refs: usize,
    methods: usize,
    no_server: bool,
    auth: BTreeMap<String, usize>,
}

impl Skipped {
    fn warnings(&self) -> Vec<String> {
        let mut notes = Vec::new();
        if self.no_server {
            notes.push("no server URL (set baseUrl in the environment)".to_owned());
        }
        if self.callbacks > 0 {
            notes.push(plural(self.callbacks, "callback", "callbacks"));
        }
        if self.webhooks > 0 {
            notes.push(plural(self.webhooks, "webhook", "webhooks"));
        }
        if self.cookie_params > 0 {
            notes.push(plural(
                self.cookie_params,
                "cookie parameter",
                "cookie parameters",
            ));
        }
        if self.external_refs > 0 {
            notes.push(plural(
                self.external_refs,
                "external reference",
                "external references",
            ));
        }
        if self.methods > 0 {
            notes.push(plural(self.methods, "TRACE operation", "TRACE operations"));
        }
        if !self.auth.is_empty() {
            let count: usize = self.auth.values().sum();
            let kinds: Vec<&str> = self.auth.keys().map(String::as_str).collect();
            notes.push(format!(
                "{} ({})",
                plural(
                    count,
                    "request with unsupported auth",
                    "requests with unsupported auth"
                ),
                kinds.join(", ")
            ));
        }
        notes
    }
}

/// Follows local `$ref`s (`#/a/b`), counting external ones.
struct Resolver<'a> {
    root: &'a Value,
}

impl<'a> Resolver<'a> {
    fn pointer(&self, reference: &str) -> Option<&'a Value> {
        let path = reference.strip_prefix('#')?;
        let unescaped: String = path
            .split('/')
            .map(|part| part.replace("~1", "/").replace("~0", "~"))
            .collect::<Vec<_>>()
            .join("/");
        self.root.pointer(&unescaped)
    }

    /// The value with `$ref`s followed; `None` for a broken or external ref.
    fn resolve(&self, value: &'a Value, skipped: &mut Skipped) -> Option<&'a Value> {
        let mut current = value;
        for _ in 0..MAX_REF_HOPS {
            let Some(reference) = current.get("$ref").and_then(Value::as_str) else {
                return Some(current);
            };
            if !reference.starts_with('#') {
                skipped.external_refs += 1;
                return None;
            }
            current = self.pointer(reference)?;
        }
        None
    }
}

/// Reads an OpenAPI 3.0 / 3.1 document.
pub fn decode(bytes: &[u8]) -> Result<OpenApiDecoded, AppError> {
    let root = parse_document(bytes)?;
    if root.get("swagger").is_some() {
        return Err(swagger_two());
    }
    let version = root
        .get("openapi")
        .and_then(Value::as_str)
        .ok_or_else(not_openapi)?;
    if !version.starts_with("3.") {
        return Err(not_openapi());
    }
    let resolver = Resolver { root: &root };
    let mut skipped = Skipped::default();

    let info = root.get("info");
    let title = info
        .and_then(|info| info.get("title"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|title| !title.is_empty())
        .unwrap_or(FALLBACK_TITLE)
        .to_owned();
    let description = normalize_description(
        info.and_then(|info| info.get("description"))
            .and_then(Value::as_str),
    );
    let base_url = first_server(&root).unwrap_or_else(|| {
        skipped.no_server = true;
        String::new()
    });
    skipped.webhooks += root
        .get("webhooks")
        .and_then(Value::as_object)
        .map_or(0, Map::len);

    // Folders in the document's tag order, then in order of first use.
    let mut folder_order: Vec<String> = Vec::new();
    let mut tag_descriptions: HashMap<String, String> = HashMap::new();
    for tag in root
        .get("tags")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let Some(name) = tag.get("name").and_then(Value::as_str) else {
            continue;
        };
        folder_order.push(name.to_owned());
        if let Some(text) = normalize_description(tag.get("description").and_then(Value::as_str)) {
            tag_descriptions.insert(name.to_owned(), text);
        }
    }
    let mut folders: HashMap<String, Vec<FileRequest>> = HashMap::new();
    let mut root_requests = Vec::new();

    let empty = Map::new();
    let paths = root
        .get("paths")
        .and_then(Value::as_object)
        .unwrap_or(&empty);
    for (path, item) in paths {
        let Some(item) = resolver.resolve(item, &mut skipped) else {
            continue;
        };
        let shared = item.get("parameters");
        if item.get("trace").is_some() {
            skipped.methods += 1;
        }
        for (key, method) in METHODS {
            let Some(operation) = item.get(key) else {
                continue;
            };
            let request = read_operation(
                &resolver,
                &root,
                path,
                method,
                operation,
                shared,
                &mut skipped,
            );
            let tag = operation
                .get("tags")
                .and_then(Value::as_array)
                .and_then(|tags| tags.first())
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|tag| !tag.is_empty());
            match tag {
                Some(tag) => {
                    if !folder_order.iter().any(|name| name == tag) {
                        folder_order.push(tag.to_owned());
                    }
                    folders.entry(tag.to_owned()).or_default().push(request);
                }
                None => root_requests.push(request),
            }
        }
    }

    let folders = folder_order
        .into_iter()
        .filter_map(|name| {
            folders.remove(&name).map(|requests| FileFolder {
                description: tag_descriptions.remove(&name),
                name,
                folders: Vec::new(),
                requests,
            })
        })
        .collect();

    Ok(OpenApiDecoded {
        collection: FileCollection {
            name: title.clone(),
            description,
            folders,
            requests: root_requests,
        },
        environment_name: title,
        base_url,
        warnings: skipped.warnings(),
    })
}

fn first_server(root: &Value) -> Option<String> {
    let server = root.get("servers")?.as_array()?.first()?;
    let mut url = server.get("url")?.as_str()?.trim().to_owned();
    if let Some(variables) = server.get("variables").and_then(Value::as_object) {
        for (name, variable) in variables {
            let value = variable.get("default").map(scalar_text).unwrap_or_default();
            url = url.replace(&format!("{{{name}}}"), &value);
        }
    }
    let url = url.trim_end_matches('/').to_owned();
    (!url.is_empty()).then_some(url)
}

fn scalar_text(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

/// `{id}` path templates as banqeer variables (`{{id}}`).
fn path_to_url(path: &str) -> String {
    let mut out = String::with_capacity(path.len() + 16);
    out.push_str("{{");
    out.push_str(BASE_URL_VARIABLE);
    out.push_str("}}");
    let mut rest = path;
    while let Some(start) = rest.find('{') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('}') {
            Some(end) => {
                out.push_str("{{");
                out.push_str(&after[..end]);
                out.push_str("}}");
                rest = &after[end + 1..];
            }
            None => {
                out.push_str(&rest[start..]);
                rest = "";
            }
        }
    }
    out.push_str(rest);
    out
}

fn read_operation(
    resolver: &Resolver<'_>,
    root: &Value,
    path: &str,
    method: HttpMethod,
    operation: &Value,
    shared: Option<&Value>,
    skipped: &mut Skipped,
) -> FileRequest {
    let name = ["summary", "operationId"]
        .iter()
        .find_map(|key| {
            operation
                .get(*key)
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|text| !text.is_empty())
        })
        .map_or_else(|| format!("{} {path}", method.as_str()), str::to_owned);
    let description = normalize_description(operation.get("description").and_then(Value::as_str));
    let examples = read_examples(resolver, operation, skipped);
    skipped.callbacks += operation
        .get("callbacks")
        .and_then(Value::as_object)
        .map_or(0, Map::len);

    // Operation parameters override path-level ones with the same name and place.
    let mut parameters: Vec<&Value> = Vec::new();
    for list in [shared, operation.get("parameters")] {
        for parameter in list.and_then(Value::as_array).into_iter().flatten() {
            let Some(parameter) = resolver.resolve(parameter, skipped) else {
                continue;
            };
            let identity = |value: &Value| {
                (
                    value.get("name").and_then(Value::as_str).map(str::to_owned),
                    value.get("in").and_then(Value::as_str).map(str::to_owned),
                )
            };
            let id = identity(parameter);
            parameters.retain(|existing| identity(existing) != id);
            parameters.push(parameter);
        }
    }

    let mut params = Vec::new();
    let mut headers = Vec::new();
    for parameter in parameters {
        let Some(name) = parameter.get("name").and_then(Value::as_str) else {
            continue;
        };
        let required = parameter
            .get("required")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let row = KeyValue {
            key: name.to_owned(),
            value: parameter_example(resolver, parameter, skipped),
            enabled: required,
        };
        match parameter.get("in").and_then(Value::as_str) {
            Some("query") => params.push(row),
            Some("header") => headers.push(row),
            Some("cookie") => skipped.cookie_params += 1,
            _ => {}
        }
    }

    let body = operation
        .get("requestBody")
        .and_then(|body| resolver.resolve(body, skipped))
        .map_or(RequestBody::None {}, |body| {
            read_body(resolver, body, skipped)
        });
    let auth = read_security(resolver, root, operation, skipped);

    FileRequest {
        name,
        request: RequestDraft {
            method,
            url: path_to_url(path),
            params,
            headers,
            body,
            auth,
            description,
        },
        examples,
    }
}

/// Examples from an operation's documented responses: each media type's
/// `example`, or each entry of its `examples`. Ranges (`2XX`) and `default`
/// have no status code, so they are left out.
fn read_examples(
    resolver: &Resolver<'_>,
    operation: &Value,
    skipped: &mut Skipped,
) -> Vec<FileExample> {
    let mut examples = Vec::new();
    let Some(responses) = operation.get("responses").and_then(Value::as_object) else {
        return examples;
    };
    for (code, response) in responses {
        let Ok(status_code) = code.parse::<u16>() else {
            continue;
        };
        let Some(response) = resolver.resolve(response, skipped) else {
            continue;
        };
        let summary = response
            .get("description")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|text| !text.is_empty() && !text.contains('\n'))
            .map(str::to_owned);
        let Some(content) = response.get("content").and_then(Value::as_object) else {
            continue;
        };
        for (media, media_object) in content {
            let mut found: Vec<(Option<String>, &Value)> = Vec::new();
            if let Some(example) = media_object.get("example") {
                found.push((None, example));
            }
            if let Some(named) = media_object.get("examples").and_then(Value::as_object) {
                for (key, entry) in named {
                    if let Some(value) = resolver
                        .resolve(entry, skipped)
                        .and_then(|entry| entry.get("value"))
                    {
                        found.push((Some(key.clone()), value));
                    }
                }
            }
            for (key, value) in found {
                let body = match value {
                    Value::String(text) => text.clone(),
                    other => serde_json::to_string_pretty(other).unwrap_or_default(),
                };
                let name = key
                    .or_else(|| summary.clone())
                    .unwrap_or_else(|| code.clone());
                examples.push(FileExample {
                    name,
                    status_code,
                    status_text: summary.clone(),
                    headers: vec![ResponseHeader {
                        key: "content-type".into(),
                        value: media.clone(),
                    }],
                    content_type: Some(media.clone()),
                    body,
                });
            }
        }
    }
    examples
}

fn first_example<'a>(
    resolver: &Resolver<'a>,
    holder: &'a Value,
    skipped: &mut Skipped,
) -> Option<&'a Value> {
    if let Some(example) = holder.get("example") {
        return Some(example);
    }
    let examples = holder.get("examples")?.as_object()?;
    let first = examples.values().next()?;
    resolver.resolve(first, skipped)?.get("value")
}

fn parameter_example(resolver: &Resolver<'_>, parameter: &Value, skipped: &mut Skipped) -> String {
    if let Some(example) = first_example(resolver, parameter, skipped) {
        return scalar_text(example);
    }
    let Some(schema) = parameter
        .get("schema")
        .and_then(|schema| resolver.resolve(schema, skipped))
    else {
        return String::new();
    };
    ["example", "default"]
        .iter()
        .find_map(|key| schema.get(*key))
        .or_else(|| {
            schema
                .get("enum")
                .and_then(Value::as_array)
                .and_then(|values| values.first())
        })
        .map(scalar_text)
        .unwrap_or_default()
}

fn is_json(media: &str) -> bool {
    let media = media.split(';').next().unwrap_or("").trim();
    media == "application/json" || media.ends_with("+json")
}

fn read_body(resolver: &Resolver<'_>, body: &Value, skipped: &mut Skipped) -> RequestBody {
    let Some(content) = body.get("content").and_then(Value::as_object) else {
        return RequestBody::None {};
    };
    let pick = |test: &dyn Fn(&str) -> bool| content.iter().find(|(media, _)| test(media));
    let chosen = pick(&is_json)
        .or_else(|| pick(&|media| media.starts_with("application/x-www-form-urlencoded")))
        .or_else(|| pick(&|media| media.starts_with("multipart/form-data")))
        .or_else(|| content.iter().next());
    let Some((media, media_object)) = chosen else {
        return RequestBody::None {};
    };
    let schema = media_object
        .get("schema")
        .and_then(|schema| resolver.resolve(schema, skipped));

    if is_json(media) {
        let example = first_example(resolver, media_object, skipped)
            .cloned()
            .or_else(|| {
                // The unresolved schema, so a `$ref` cycle is caught at the top.
                media_object
                    .get("schema")
                    .map(|schema| sample(resolver, schema, 0, &mut Vec::new(), skipped))
            });
        let text = example
            .map(|value| serde_json::to_string_pretty(&value).unwrap_or_default())
            .unwrap_or_default();
        return RequestBody::Json { text };
    }
    if media.starts_with("application/x-www-form-urlencoded") {
        return RequestBody::FormUrlEncoded {
            fields: properties(resolver, schema, skipped)
                .into_iter()
                .map(|(key, property)| KeyValue {
                    key,
                    value: sample_text(resolver, property, skipped),
                    enabled: true,
                })
                .collect(),
        };
    }
    if media.starts_with("multipart/form-data") {
        return RequestBody::Multipart {
            parts: properties(resolver, schema, skipped)
                .into_iter()
                .map(|(key, property)| {
                    if is_binary(resolver, property, skipped) {
                        MultipartPart::File {
                            key,
                            file_path: String::new(),
                            enabled: true,
                        }
                    } else {
                        MultipartPart::Text {
                            key,
                            value: sample_text(resolver, property, skipped),
                            enabled: true,
                        }
                    }
                })
                .collect(),
        };
    }
    if media.starts_with("application/octet-stream") {
        return RequestBody::Binary { file_path: None };
    }
    let text = first_example(resolver, media_object, skipped)
        .map(scalar_text)
        .unwrap_or_default();
    RequestBody::Raw {
        text,
        content_type: media.clone(),
    }
}

fn properties<'a>(
    resolver: &Resolver<'a>,
    schema: Option<&'a Value>,
    skipped: &mut Skipped,
) -> Vec<(String, &'a Value)> {
    let Some(schema) = schema else {
        return Vec::new();
    };
    let mut out = Vec::new();
    let mut schemas = vec![schema];
    if let Some(all) = schema.get("allOf").and_then(Value::as_array) {
        schemas.extend(
            all.iter()
                .filter_map(|part| resolver.resolve(part, skipped)),
        );
    }
    for schema in schemas {
        if let Some(props) = schema.get("properties").and_then(Value::as_object) {
            for (key, property) in props {
                if let Some(property) = resolver.resolve(property, skipped) {
                    out.push((key.clone(), property));
                }
            }
        }
    }
    out
}

fn is_binary(resolver: &Resolver<'_>, property: &Value, skipped: &mut Skipped) -> bool {
    let binary = |schema: &Value| {
        matches!(
            schema.get("format").and_then(Value::as_str),
            Some("binary" | "base64")
        ) || schema.get("contentMediaType").is_some()
    };
    if binary(property) {
        return true;
    }
    property
        .get("items")
        .and_then(|items| resolver.resolve(items, skipped))
        .is_some_and(binary)
}

fn sample_text(resolver: &Resolver<'_>, schema: &Value, skipped: &mut Skipped) -> String {
    scalar_text(&sample(resolver, schema, 0, &mut Vec::new(), skipped))
}

fn schema_type(schema: &Value) -> Option<&str> {
    match schema.get("type") {
        Some(Value::String(kind)) => Some(kind.as_str()),
        // OpenAPI 3.1: a list such as ["string", "null"].
        Some(Value::Array(kinds)) => kinds
            .iter()
            .filter_map(Value::as_str)
            .find(|kind| *kind != "null")
            .or(Some("null")),
        _ => None,
    }
}

/// An example value built from a schema: its example / default / enum when
/// given, else a placeholder per type. Depth-limited; `$ref` cycles stop
/// with `null`.
fn sample(
    resolver: &Resolver<'_>,
    schema: &Value,
    depth: usize,
    visiting: &mut Vec<String>,
    skipped: &mut Skipped,
) -> Value {
    if depth > MAX_SAMPLE_DEPTH {
        return Value::Null;
    }
    if let Some(reference) = schema.get("$ref").and_then(Value::as_str) {
        if visiting.iter().any(|seen| seen == reference) {
            return Value::Null;
        }
        let Some(target) = resolver.resolve(schema, skipped) else {
            return Value::Null;
        };
        visiting.push(reference.to_owned());
        let value = sample(resolver, target, depth + 1, visiting, skipped);
        visiting.pop();
        return value;
    }
    for key in ["example", "default", "const"] {
        if let Some(value) = schema.get(key) {
            return value.clone();
        }
    }
    if let Some(Value::Array(examples)) = schema.get("examples")
        && let Some(first) = examples.first()
    {
        return first.clone();
    }
    if let Some(first) = schema
        .get("enum")
        .and_then(Value::as_array)
        .and_then(|values| values.first())
    {
        return first.clone();
    }
    if let Some(all) = schema.get("allOf").and_then(Value::as_array) {
        let mut merged = Map::new();
        for part in all {
            if let Value::Object(object) = sample(resolver, part, depth + 1, visiting, skipped) {
                merged.extend(object);
            }
        }
        return Value::Object(merged);
    }
    for key in ["oneOf", "anyOf"] {
        if let Some(first) = schema
            .get(key)
            .and_then(Value::as_array)
            .and_then(|options| options.first())
        {
            return sample(resolver, first, depth + 1, visiting, skipped);
        }
    }
    let kind = schema_type(schema).or_else(|| {
        if schema.get("properties").is_some() {
            Some("object")
        } else if schema.get("items").is_some() {
            Some("array")
        } else {
            None
        }
    });
    match kind {
        Some("object") => {
            let mut object = Map::new();
            if let Some(props) = schema.get("properties").and_then(Value::as_object) {
                for (key, property) in props {
                    object.insert(
                        key.clone(),
                        sample(resolver, property, depth + 1, visiting, skipped),
                    );
                }
            }
            Value::Object(object)
        }
        Some("array") => match schema.get("items") {
            Some(items) => {
                Value::Array(vec![sample(resolver, items, depth + 1, visiting, skipped)])
            }
            None => Value::Array(Vec::new()),
        },
        Some("integer" | "number") => json!(0),
        Some("boolean") => json!(true),
        Some("null") | None => Value::Null,
        Some(_) => Value::String(
            match schema.get("format").and_then(Value::as_str) {
                Some("date-time") => "2024-01-01T00:00:00Z",
                Some("date") => "2024-01-01",
                Some("email") => "user@example.com",
                Some("uuid") => "3fa85f64-5717-4562-b3fc-2c963f66afa6",
                Some("uri" | "url") => "https://example.com",
                _ => "string",
            }
            .to_owned(),
        ),
    }
}

fn read_security(
    resolver: &Resolver<'_>,
    root: &Value,
    operation: &Value,
    skipped: &mut Skipped,
) -> Auth {
    // An operation's `security` (even an empty list) replaces the global one.
    let requirements = operation
        .get("security")
        .or_else(|| root.get("security"))
        .and_then(Value::as_array);
    let Some(name) = requirements
        .and_then(|list| list.first())
        .and_then(Value::as_object)
        .and_then(|requirement| requirement.keys().next())
    else {
        return Auth::None {};
    };
    let Some(scheme) = root
        .pointer("/components/securitySchemes")
        .and_then(|schemes| schemes.get(name))
        .and_then(|scheme| resolver.resolve(scheme, skipped))
    else {
        return Auth::None {};
    };
    let kind = scheme.get("type").and_then(Value::as_str).unwrap_or("");
    match kind {
        "http" => match scheme
            .get("scheme")
            .and_then(Value::as_str)
            .map(str::to_ascii_lowercase)
            .as_deref()
        {
            Some("basic") => Auth::Basic {
                username: "{{username}}".into(),
                password: "{{password}}".into(),
            },
            Some("bearer") => Auth::Bearer {
                token: "{{token}}".into(),
            },
            other => {
                let label = format!("http {}", other.unwrap_or("?"));
                *skipped.auth.entry(label).or_default() += 1;
                Auth::None {}
            }
        },
        "apiKey" => {
            let key = scheme
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("X-API-Key")
                .to_owned();
            match scheme.get("in").and_then(Value::as_str) {
                Some("header") => Auth::ApiKey {
                    key,
                    value: "{{apiKey}}".into(),
                    location: ApiKeyLocation::Header,
                },
                Some("query") => Auth::ApiKey {
                    key,
                    value: "{{apiKey}}".into(),
                    location: ApiKeyLocation::Query,
                },
                _ => {
                    *skipped.auth.entry("cookie API key".into()).or_default() += 1;
                    Auth::None {}
                }
            }
        }
        other => {
            *skipped.auth.entry(other.to_owned()).or_default() += 1;
            Auth::None {}
        }
    }
}

// ---------------------------------------------------------------- writing

/// Output format of an export.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExportFormat {
    Yaml,
    Json,
}

impl ExportFormat {
    /// JSON for a `.json` file name, YAML otherwise.
    pub fn for_file_name(name: &str) -> Self {
        if name.to_ascii_lowercase().ends_with(".json") {
            ExportFormat::Json
        } else {
            ExportFormat::Yaml
        }
    }
}

/// An encoded document and what could not be written.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpenApiEncoded {
    pub bytes: Vec<u8>,
    pub warnings: Vec<String>,
}

/// Splits a URL into its server and path: a leading `{{var}}` or
/// `scheme://host[:port]` is the server.
fn split_server(url: &str) -> (Option<String>, String) {
    let url = url.trim();
    if let Some(rest) = url.strip_prefix("{{")
        && let Some(end) = rest.find("}}")
    {
        let name = rest[..end].trim().to_owned();
        return (Some(format!("{{{{{name}}}}}")), rest[end + 2..].to_owned());
    }
    if let Some(scheme_end) = url.find("://") {
        let after = &url[scheme_end + 3..];
        let path_start = after.find('/').unwrap_or(after.len());
        return (
            Some(url[..scheme_end + 3 + path_start].to_owned()),
            after[path_start..].to_owned(),
        );
    }
    (None, url.to_owned())
}

/// A path with `{{x}}` and `:x` segments as `{x}`, plus the parameter names.
fn template_path(path: &str) -> (String, Vec<String>) {
    let mut names = Vec::new();
    let mut out = String::new();
    let path = if path.is_empty() { "/" } else { path };
    let path = if path.starts_with('/') {
        path.to_owned()
    } else {
        format!("/{path}")
    };
    for (index, segment) in path.split('/').enumerate() {
        if index > 0 {
            out.push('/');
        }
        let name = if let Some(inner) = segment
            .strip_prefix("{{")
            .and_then(|rest| rest.strip_suffix("}}"))
        {
            Some(inner.trim())
        } else {
            segment.strip_prefix(':').filter(|name| !name.is_empty())
        };
        match name {
            Some(name) => {
                out.push('{');
                out.push_str(name);
                out.push('}');
                if !names.iter().any(|seen| seen == name) {
                    names.push(name.to_owned());
                }
            }
            None => out.push_str(segment),
        }
    }
    (out, names)
}

fn parameter(name: &str, place: &str, required: bool, example: Option<&str>) -> Value {
    let mut object = Map::new();
    object.insert("name".into(), json!(name));
    object.insert("in".into(), json!(place));
    object.insert("required".into(), json!(required));
    object.insert("schema".into(), json!({ "type": "string" }));
    if let Some(example) = example.filter(|example| !example.is_empty()) {
        object.insert("example".into(), json!(example));
    }
    Value::Object(object)
}

fn string_properties(rows: impl Iterator<Item = (String, Value)>) -> Value {
    let properties: Map<String, Value> = rows.collect();
    json!({ "type": "object", "properties": properties })
}

fn request_body(body: &RequestBody) -> Option<Value> {
    let content = match body {
        RequestBody::None {} => return None,
        RequestBody::Json { text } => {
            let example =
                serde_json::from_str::<Value>(text).unwrap_or_else(|_| Value::String(text.clone()));
            json!({ "application/json": { "example": example } })
        }
        RequestBody::Raw { text, content_type } => json!({
            content_type.as_str(): { "schema": { "type": "string" }, "example": text }
        }),
        RequestBody::FormUrlEncoded { fields } => json!({
            "application/x-www-form-urlencoded": {
                "schema": string_properties(fields.iter().map(|field| {
                    (field.key.clone(), json!({ "type": "string", "example": field.value }))
                })),
            }
        }),
        RequestBody::Multipart { parts } => json!({
            "multipart/form-data": {
                "schema": string_properties(parts.iter().map(|part| match part {
                    MultipartPart::Text { key, value, .. } => {
                        (key.clone(), json!({ "type": "string", "example": value }))
                    }
                    MultipartPart::File { key, .. } => {
                        (key.clone(), json!({ "type": "string", "format": "binary" }))
                    }
                })),
            }
        }),
        RequestBody::Binary { .. } => json!({
            "application/octet-stream": { "schema": { "type": "string", "format": "binary" } }
        }),
    };
    Some(json!({ "content": content }))
}

/// The security scheme name and definition for an auth, `None` for no auth.
fn security_scheme(auth: &Auth) -> Option<(String, Value)> {
    match auth {
        Auth::None {} => None,
        Auth::Basic { .. } => Some((
            "basicAuth".into(),
            json!({ "type": "http", "scheme": "basic" }),
        )),
        Auth::Bearer { .. } => Some((
            "bearerAuth".into(),
            json!({ "type": "http", "scheme": "bearer" }),
        )),
        Auth::ApiKey { key, location, .. } => {
            let place = match location {
                ApiKeyLocation::Header => "header",
                ApiKeyLocation::Query => "query",
            };
            let clean: String = key
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                .collect();
            Some((
                format!("apiKey_{place}_{clean}"),
                json!({ "type": "apiKey", "name": key, "in": place }),
            ))
        }
    }
}

/// The documented responses: the examples grouped by status code (one
/// `example`, or named `examples` when several share a code and type), or a
/// placeholder `default` response (the spec requires one).
fn write_responses(examples: &[FileExample]) -> Value {
    if examples.is_empty() {
        return json!({ "default": { "description": "Response" } });
    }
    let mut by_code: BTreeMap<String, Vec<&FileExample>> = BTreeMap::new();
    for example in examples {
        by_code
            .entry(example.status_code.to_string())
            .or_default()
            .push(example);
    }
    let mut responses = Map::new();
    for (code, group) in by_code {
        let description = group
            .iter()
            .find_map(|example| example.status_text.clone())
            .unwrap_or_else(|| group[0].name.clone());
        let mut by_type: BTreeMap<String, Vec<&FileExample>> = BTreeMap::new();
        for example in &group {
            let media = example
                .content_type
                .as_deref()
                .and_then(|value| value.split(';').next())
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .unwrap_or("text/plain")
                .to_owned();
            by_type.entry(media).or_default().push(example);
        }
        let mut content = Map::new();
        for (media, examples) in by_type {
            let value_of = |example: &FileExample| {
                if is_json(&media) {
                    serde_json::from_str::<Value>(&example.body)
                        .unwrap_or_else(|_| Value::String(example.body.clone()))
                } else {
                    Value::String(example.body.clone())
                }
            };
            let entry = if let [only] = examples.as_slice() {
                json!({ "example": value_of(only) })
            } else {
                let named: Map<String, Value> = examples
                    .iter()
                    .map(|example| {
                        (
                            example.name.clone(),
                            json!({ "summary": example.name, "value": value_of(example) }),
                        )
                    })
                    .collect();
                json!({ "examples": named })
            };
            content.insert(media, entry);
        }
        responses.insert(
            code,
            json!({ "description": description, "content": content }),
        );
    }
    Value::Object(responses)
}

struct Writer<'a> {
    server_values: &'a HashMap<String, String>,
    servers: Vec<String>,
    tags: Vec<String>,
    tag_descriptions: HashMap<String, String>,
    paths: BTreeMap<String, Map<String, Value>>,
    schemes: BTreeMap<String, Value>,
    duplicates: usize,
}

impl Writer<'_> {
    fn add_request(&mut self, request: &FileRequest, tag: Option<&str>) {
        let draft = &request.request;
        let (server, rest) = split_server(&draft.url);
        if let Some(server) = server
            && !self.servers.contains(&server)
        {
            self.servers.push(server);
        }
        let (path, path_names) = template_path(&rest);
        let method = draft.method.as_str().to_ascii_lowercase();
        let item = self.paths.entry(path).or_default();
        if item.contains_key(&method) {
            self.duplicates += 1;
            return;
        }

        let mut operation = Map::new();
        if let Some(tag) = tag {
            operation.insert("tags".into(), json!([tag]));
            if !self.tags.iter().any(|seen| seen == tag) {
                self.tags.push(tag.to_owned());
            }
        }
        operation.insert("summary".into(), json!(request.name));
        if let Some(description) = &draft.description {
            operation.insert("description".into(), json!(description));
        }

        let auth_header = match &draft.auth {
            Auth::ApiKey {
                key,
                location: ApiKeyLocation::Header,
                ..
            } => Some(key.to_ascii_lowercase()),
            Auth::Basic { .. } | Auth::Bearer { .. } => Some("authorization".to_owned()),
            _ => None,
        };
        let mut parameters: Vec<Value> = path_names
            .iter()
            .map(|name| parameter(name, "path", true, None))
            .collect();
        for param in draft.params.iter().filter(|param| !param.key.is_empty()) {
            parameters.push(parameter(&param.key, "query", false, Some(&param.value)));
        }
        for header in draft.headers.iter().filter(|header| {
            let key = header.key.to_ascii_lowercase();
            !key.is_empty() && key != "content-type" && auth_header.as_deref() != Some(&key)
        }) {
            parameters.push(parameter(&header.key, "header", false, Some(&header.value)));
        }
        if !parameters.is_empty() {
            operation.insert("parameters".into(), Value::Array(parameters));
        }
        if let Some(body) = request_body(&draft.body) {
            operation.insert("requestBody".into(), body);
        }
        if let Some((name, scheme)) = security_scheme(&draft.auth) {
            operation.insert("security".into(), json!([{ name.clone(): [] }]));
            self.schemes.insert(name, scheme);
        }
        operation.insert("responses".into(), write_responses(&request.examples));
        item.insert(method, Value::Object(operation));
    }

    fn add_folder(&mut self, folder: &FileFolder, parent: Option<&str>) {
        let tag = match parent {
            Some(parent) => format!("{parent} / {}", folder.name),
            None => folder.name.clone(),
        };
        if !self.tags.iter().any(|seen| seen == &tag) {
            self.tags.push(tag.clone());
        }
        if let Some(description) = &folder.description {
            self.tag_descriptions
                .insert(tag.clone(), description.clone());
        }
        for request in &folder.requests {
            self.add_request(request, Some(&tag));
        }
        for child in &folder.folders {
            self.add_folder(child, Some(&tag));
        }
    }

    fn server_entry(&self, server: &str) -> Value {
        // `{{var}}` becomes an OpenAPI server variable.
        if let Some(name) = server
            .strip_prefix("{{")
            .and_then(|rest| rest.strip_suffix("}}"))
        {
            let default = self.server_values.get(name).cloned().unwrap_or_default();
            return json!({
                "url": format!("{{{name}}}"),
                "variables": { name: { "default": default } },
            });
        }
        json!({ "url": server })
    }
}

/// Key order for readable output (unknown keys follow, sorted).
const KEY_ORDER: [&str; 34] = [
    "openapi",
    "info",
    "title",
    "description",
    "version",
    "servers",
    "url",
    "variables",
    "default",
    "tags",
    "name",
    "paths",
    "get",
    "post",
    "put",
    "patch",
    "delete",
    "head",
    "options",
    "summary",
    "parameters",
    "in",
    "required",
    "schema",
    "type",
    "format",
    "example",
    "requestBody",
    "content",
    "security",
    "responses",
    "components",
    "securitySchemes",
    "scheme",
];

fn ordered(value: &Value) -> Yaml {
    match value {
        Value::Null => Yaml::Null,
        Value::Bool(flag) => Yaml::Bool(*flag),
        Value::Number(number) => serde_yaml_ng::to_value(number).unwrap_or(Yaml::Null),
        Value::String(text) => Yaml::String(text.clone()),
        Value::Array(items) => Yaml::Sequence(items.iter().map(ordered).collect()),
        Value::Object(object) => {
            let mut keys: Vec<&String> = object.keys().collect();
            keys.sort_by_key(|key| {
                (
                    KEY_ORDER
                        .iter()
                        .position(|known| known == key)
                        .unwrap_or(KEY_ORDER.len()),
                    (*key).clone(),
                )
            });
            let mut mapping = Mapping::new();
            for key in keys {
                mapping.insert(Yaml::String(key.clone()), ordered(&object[key]));
            }
            Yaml::Mapping(mapping)
        }
    }
}

/// The collection as an OpenAPI 3.0.3 document. `server_values` fills the
/// defaults of `{{var}}` servers (non-secret values only, from the caller).
pub fn encode(
    collection: &FileCollection,
    format: ExportFormat,
    server_values: &HashMap<String, String>,
) -> Result<OpenApiEncoded, AppError> {
    let mut writer = Writer {
        server_values,
        servers: Vec::new(),
        tags: Vec::new(),
        tag_descriptions: HashMap::new(),
        paths: BTreeMap::new(),
        schemes: BTreeMap::new(),
        duplicates: 0,
    };
    for request in &collection.requests {
        writer.add_request(request, None);
    }
    for folder in &collection.folders {
        writer.add_folder(folder, None);
    }

    let mut info = Map::new();
    info.insert("title".into(), json!(collection.name));
    if let Some(description) = &collection.description {
        info.insert("description".into(), json!(description));
    }
    info.insert("version".into(), json!("1.0.0"));

    let mut document = Map::new();
    document.insert("openapi".into(), json!(EXPORT_VERSION));
    document.insert("info".into(), Value::Object(info));
    if !writer.servers.is_empty() {
        let servers: Vec<Value> = writer
            .servers
            .iter()
            .map(|server| writer.server_entry(server))
            .collect();
        document.insert("servers".into(), Value::Array(servers));
    }
    if !writer.tags.is_empty() {
        let tags: Vec<Value> = writer
            .tags
            .iter()
            .map(|tag| match writer.tag_descriptions.get(tag) {
                Some(description) => json!({ "name": tag, "description": description }),
                None => json!({ "name": tag }),
            })
            .collect();
        document.insert("tags".into(), Value::Array(tags));
    }
    let paths: Map<String, Value> = writer
        .paths
        .into_iter()
        .filter(|(_, item)| !item.is_empty())
        .map(|(path, item)| (path, Value::Object(item)))
        .collect();
    document.insert("paths".into(), Value::Object(paths));
    if !writer.schemes.is_empty() {
        let schemes: Map<String, Value> = writer.schemes.into_iter().collect();
        document.insert(
            "components".into(),
            json!({ "securitySchemes": Value::Object(schemes) }),
        );
    }

    let tree = ordered(&Value::Object(document));
    let mut bytes = match format {
        ExportFormat::Yaml => serde_yaml_ng::to_string(&tree)
            .map_err(|_| AppError::internal("Could not encode the OpenAPI document."))?
            .into_bytes(),
        ExportFormat::Json => serde_json::to_vec_pretty(&tree)
            .map_err(|_| AppError::internal("Could not encode the OpenAPI document."))?,
    };
    if !bytes.ends_with(b"\n") {
        bytes.push(b'\n');
    }
    let warnings = if writer.duplicates > 0 {
        vec![format!(
            "{} with the same method and path (kept the first)",
            plural(writer.duplicates, "request", "requests")
        )]
    } else {
        Vec::new()
    };
    Ok(OpenApiEncoded { bytes, warnings })
}

/// Names `{{var}}` servers would need, used by callers to look up values.
pub fn server_variables(collection: &FileCollection) -> BTreeSet<String> {
    fn walk(requests: &[FileRequest], folders: &[FileFolder], out: &mut BTreeSet<String>) {
        for request in requests {
            if let (Some(server), _) = split_server(&request.request.url)
                && let Some(name) = server
                    .strip_prefix("{{")
                    .and_then(|rest| rest.strip_suffix("}}"))
            {
                out.insert(name.to_owned());
            }
        }
        for folder in folders {
            walk(&folder.requests, &folder.folders, out);
        }
    }
    let mut out = BTreeSet::new();
    walk(&collection.requests, &collection.folders, &mut out);
    out
}

#[cfg(test)]
#[path = "openapi_tests.rs"]
mod tests;
