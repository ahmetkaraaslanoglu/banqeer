//! Resolved draft → `reqwest::Request`: URL with query, headers, auth, body
//! (`system-overview.md` section 3). Nothing here logs URLs, header values,
//! bodies, or file paths.

use std::fmt::Write as _;
use std::time::Duration;

use reqwest::header::{CONTENT_TYPE, HeaderMap, HeaderName, HeaderValue};
use reqwest::{Client, Method, Url, multipart};

use crate::error::{AppError, ErrorCode};
use crate::http::auth::{self, AuthEffect};
use crate::models::request::{KeyValue, MultipartPart, RequestBody, RequestDraft};

const JSON: &str = "application/json";
const FORM: &str = "application/x-www-form-urlencoded";
const OCTET_STREAM: &str = "application/octet-stream";

fn url_error() -> AppError {
    AppError::validation("url", "The URL is not valid.")
}

fn file_error(field: String) -> AppError {
    AppError::new(ErrorCode::Io, "A body file could not be read.").with_detail("field", field)
}

fn is_hex(byte: u8) -> bool {
    byte.is_ascii_hexdigit()
}

/// Percent-encodes a query key or value. Unreserved characters and
/// `! $ ' ( ) * , ; : @ / ?` are kept, a valid `%XX` sequence is kept, every
/// other byte is encoded.
pub fn encode_query_component(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        let byte = bytes[i];
        if byte == b'%' && i + 2 < bytes.len() && is_hex(bytes[i + 1]) && is_hex(bytes[i + 2]) {
            out.push_str(&input[i..i + 3]);
            i += 3;
            continue;
        }
        let keep = byte.is_ascii_alphanumeric()
            || matches!(
                byte,
                b'-' | b'.'
                    | b'_'
                    | b'~'
                    | b'!'
                    | b'$'
                    | b'\''
                    | b'('
                    | b')'
                    | b'*'
                    | b','
                    | b';'
                    | b':'
                    | b'@'
                    | b'/'
                    | b'?'
            );
        if keep {
            out.push(char::from(byte));
        } else {
            let _ = write!(out, "%{byte:02X}");
        }
        i += 1;
    }
    out
}

/// `application/x-www-form-urlencoded` encoding of one key or value: space
/// becomes `+`, everything but `A-Z a-z 0-9 * - . _` is `%XX` encoded.
pub fn encode_form_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        if byte == b' ' {
            out.push('+');
        } else if byte.is_ascii_alphanumeric() || matches!(byte, b'*' | b'-' | b'.' | b'_') {
            out.push(char::from(byte));
        } else {
            let _ = write!(out, "%{byte:02X}");
        }
    }
    out
}

/// Enabled rows that have a key or a value, in order.
fn active_rows(rows: &[KeyValue]) -> impl Iterator<Item = &KeyValue> {
    rows.iter()
        .filter(|row| row.enabled && !(row.key.is_empty() && row.value.is_empty()))
}

fn query_pair(key: &str, value: &str) -> String {
    let key = encode_query_component(key);
    if value.is_empty() {
        key
    } else {
        format!("{key}={}", encode_query_component(value))
    }
}

/// Builds the URL: scheme check, enabled params, then the API Key query
/// parameter. A `#fragment` stays after the query.
pub fn build_url(draft: &RequestDraft, auth_query: Option<(&str, &str)>) -> Result<Url, AppError> {
    let raw = draft.url.trim();
    let lower = raw.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return Err(AppError::validation(
            "url",
            "The URL must start with http:// or https://.",
        ));
    }
    let (base, fragment) = match raw.find('#') {
        Some(index) => (&raw[..index], Some(&raw[index..])),
        None => (raw, None),
    };

    let mut pairs: Vec<String> = active_rows(&draft.params)
        .map(|row| query_pair(&row.key, &row.value))
        .collect();
    if let Some((key, value)) = auth_query {
        pairs.push(query_pair(key, value));
    }

    let mut url = base.to_owned();
    if !pairs.is_empty() {
        url.push(if base.contains('?') { '&' } else { '?' });
        url.push_str(&pairs.join("&"));
    }
    if let Some(fragment) = fragment {
        url.push_str(fragment);
    }
    let parsed = Url::parse(&url).map_err(|_| url_error())?;
    if parsed.host_str().is_none_or(str::is_empty) {
        return Err(url_error());
    }
    Ok(parsed)
}

/// Enabled manual headers (duplicates kept), with the auth header replacing
/// any manual header of the same name.
pub fn build_headers(
    draft: &RequestDraft,
    auth_header: Option<(HeaderName, HeaderValue)>,
) -> Result<HeaderMap, AppError> {
    let mut headers = HeaderMap::new();
    for (index, row) in draft.headers.iter().enumerate() {
        if !row.enabled || row.key.is_empty() {
            continue;
        }
        let name = HeaderName::from_bytes(row.key.as_bytes()).map_err(|_| {
            AppError::validation(
                format!("headers.{index}.key"),
                "The header name is not valid.",
            )
        })?;
        let value = HeaderValue::from_str(&row.value).map_err(|_| {
            AppError::validation(
                format!("headers.{index}.value"),
                "The header value contains characters a header cannot carry.",
            )
        })?;
        headers.append(name, value);
    }
    if let Some((name, value)) = auth_header {
        // `HeaderName` is lower-case, so this is case-insensitive.
        headers.remove(&name);
        headers.insert(name, value);
    }
    Ok(headers)
}

fn set_default_content_type(headers: &mut HeaderMap, value: &'static str) {
    if !headers.contains_key(CONTENT_TYPE) {
        headers.insert(CONTENT_TYPE, HeaderValue::from_static(value));
    }
}

async fn multipart_form(parts: &[MultipartPart]) -> Result<multipart::Form, AppError> {
    let mut form = multipart::Form::new();
    for (index, part) in parts.iter().enumerate() {
        match part {
            MultipartPart::Text {
                key,
                value,
                enabled,
            } => {
                if *enabled {
                    form = form.text(key.clone(), value.clone());
                }
            }
            MultipartPart::File {
                key,
                file_path,
                enabled,
            } => {
                if *enabled {
                    let file = multipart::Part::file(file_path)
                        .await
                        .map_err(|_| file_error(format!("body.parts.{index}.filePath")))?;
                    form = form.part(key.clone(), file);
                }
            }
        }
    }
    Ok(form)
}

/// Builds the request for an already resolved draft. Opens body files (the
/// only async step); fails before anything is sent.
pub async fn build_request(
    client: &Client,
    draft: &RequestDraft,
    timeout_ms: u64,
) -> Result<reqwest::Request, AppError> {
    let effect = auth::apply(&draft.auth)?;
    let (auth_header, auth_query) = match &effect {
        AuthEffect::None => (None, None),
        AuthEffect::Header(name, value) => (Some((name.clone(), value.clone())), None),
        AuthEffect::Query { key, value } => (None, Some((key.as_str(), value.as_str()))),
    };

    let url = build_url(draft, auth_query)?;
    let mut headers = build_headers(draft, auth_header)?;
    let method = Method::from_bytes(draft.method.as_str().as_bytes())
        .map_err(|_| AppError::validation("method", "The method is not valid."))?;

    let mut multipart_body = None;
    let mut body: Option<reqwest::Body> = None;
    match &draft.body {
        RequestBody::None {} => {}
        RequestBody::Json { text } => {
            set_default_content_type(&mut headers, JSON);
            body = Some(text.clone().into());
        }
        RequestBody::Raw { text, content_type } => {
            let content_type = content_type.trim();
            if !headers.contains_key(CONTENT_TYPE) && !content_type.is_empty() {
                let value = HeaderValue::from_str(content_type).map_err(|_| {
                    AppError::validation("body.contentType", "The content type is not valid.")
                })?;
                headers.insert(CONTENT_TYPE, value);
            }
            body = Some(text.clone().into());
        }
        RequestBody::FormUrlEncoded { fields } => {
            set_default_content_type(&mut headers, FORM);
            let encoded = active_rows(fields)
                .map(|row| {
                    format!(
                        "{}={}",
                        encode_form_component(&row.key),
                        encode_form_component(&row.value)
                    )
                })
                .collect::<Vec<_>>()
                .join("&");
            body = Some(encoded.into());
        }
        RequestBody::Multipart { parts } => {
            // The generated boundary always wins.
            headers.remove(CONTENT_TYPE);
            multipart_body = Some(multipart_form(parts).await?);
        }
        RequestBody::Binary { file_path } => {
            let Some(file_path) = file_path else {
                return Err(AppError::validation(
                    "body.filePath",
                    "Choose a file to send.",
                ));
            };
            let file = tokio::fs::File::open(file_path)
                .await
                .map_err(|_| file_error("body.filePath".to_owned()))?;
            set_default_content_type(&mut headers, OCTET_STREAM);
            body = Some(file.into());
        }
    }

    let mut builder = client.request(method, url).headers(headers);
    if timeout_ms > 0 {
        builder = builder.timeout(Duration::from_millis(timeout_ms));
    }
    if let Some(form) = multipart_body {
        builder = builder.multipart(form);
    }
    if let Some(body) = body {
        builder = builder.body(body);
    }
    builder
        .build()
        .map_err(|_| AppError::validation("url", "The request could not be built."))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::request::{ApiKeyLocation, Auth, HttpMethod};

    fn kv(key: &str, value: &str, enabled: bool) -> KeyValue {
        KeyValue {
            key: key.to_owned(),
            value: value.to_owned(),
            enabled,
        }
    }

    fn draft(url: &str) -> RequestDraft {
        RequestDraft {
            url: url.to_owned(),
            ..RequestDraft::default()
        }
    }

    fn field(error: &AppError) -> &str {
        error.details.as_ref().unwrap()["field"].as_str().unwrap()
    }

    async fn build(draft: &RequestDraft) -> Result<reqwest::Request, AppError> {
        build_request(&Client::new(), draft, 0).await
    }

    fn body_text(request: &reqwest::Request) -> String {
        String::from_utf8(request.body().unwrap().as_bytes().unwrap().to_vec()).unwrap()
    }

    fn header_values(request: &reqwest::Request, name: &str) -> Vec<String> {
        request
            .headers()
            .get_all(name)
            .iter()
            .map(|value| value.to_str().unwrap().to_owned())
            .collect()
    }

    #[test]
    fn query_encoding_keeps_safe_characters_and_valid_escapes() {
        assert_eq!(encode_query_component("a b"), "a%20b");
        assert_eq!(encode_query_component("a&b=c+d#e"), "a%26b%3Dc%2Bd%23e");
        assert_eq!(encode_query_component("ç"), "%C3%A7");
        assert_eq!(encode_query_component("a%20b"), "a%20b");
        assert_eq!(encode_query_component("100%"), "100%25");
        assert_eq!(encode_query_component("%zz"), "%25zz");
        assert_eq!(encode_query_component("%4"), "%254");
        assert_eq!(
            encode_query_component("/path?x:y@z!$'()*,;"),
            "/path?x:y@z!$'()*,;"
        );
        assert_eq!(encode_query_component("~-._"), "~-._");
    }

    #[test]
    fn form_encoding_uses_plus_for_space() {
        assert_eq!(encode_form_component("a b&c=d"), "a+b%26c%3Dd");
        assert_eq!(encode_form_component("*-._~"), "*-._%7E");
        assert_eq!(encode_form_component("ş"), "%C5%9F");
    }

    #[test]
    fn url_requires_http_or_https() {
        for url in ["example.com", "ftp://x", "", "  ", "file:///etc/passwd"] {
            let error = build_url(&draft(url), None).unwrap_err();
            assert_eq!(field(&error), "url", "{url}");
        }
        assert!(build_url(&draft("  HTTPS://Example.com/a "), None).is_ok());
        assert_eq!(
            field(&build_url(&draft("http://"), None).unwrap_err()),
            "url"
        );
    }

    #[test]
    fn url_appends_enabled_params_in_order() {
        let mut request = draft("https://example.com/search");
        request.params = vec![
            kv("q", "a b", true),
            kv("off", "x", false),
            kv("", "", true),
            kv("flag", "", true),
            kv("", "anon", true),
            kv("q", "ç&=", true),
        ];
        assert_eq!(
            build_url(&request, None).unwrap().as_str(),
            "https://example.com/search?q=a%20b&flag&=anon&q=%C3%A7%26%3D"
        );
    }

    #[test]
    fn url_keeps_existing_query_and_fragment() {
        let mut request = draft("https://example.com/a?x=1#section");
        request.params = vec![kv("y", "2", true)];
        assert_eq!(
            build_url(&request, Some(("key", "s p"))).unwrap().as_str(),
            "https://example.com/a?x=1&y=2&key=s%20p#section"
        );
        assert_eq!(
            build_url(&draft("https://example.com/a"), None)
                .unwrap()
                .as_str(),
            "https://example.com/a"
        );
    }

    #[test]
    fn headers_keep_order_and_duplicates_and_skip_disabled() {
        let mut request = draft("https://x");
        request.headers = vec![
            kv("X-A", "1", true),
            kv("X-Off", "0", false),
            kv("", "ignored", true),
            kv("x-a", "2", true),
        ];
        let headers = build_headers(&request, None).unwrap();
        let values: Vec<_> = headers.get_all("x-a").iter().collect();
        assert_eq!(values, ["1", "2"]);
        assert!(!headers.contains_key("x-off"));
        assert_eq!(headers.len(), 2);
    }

    #[test]
    fn invalid_headers_report_the_row() {
        let mut request = draft("https://x");
        request.headers = vec![kv("ok", "1", true), kv("bad name", "1", true)];
        assert_eq!(
            field(&build_headers(&request, None).unwrap_err()),
            "headers.1.key"
        );
        request.headers = vec![kv("ok", "line\nbreak", true)];
        assert_eq!(
            field(&build_headers(&request, None).unwrap_err()),
            "headers.0.value"
        );
    }

    #[tokio::test]
    async fn auth_header_overrides_manual_header_case_insensitively() {
        let mut request = draft("https://x");
        request.headers = vec![
            kv("AUTHORIZATION", "manual-1", true),
            kv("authorization", "manual-2", true),
        ];
        request.auth = Auth::Bearer { token: "t".into() };
        let built = build(&request).await.unwrap();
        assert_eq!(header_values(&built, "authorization"), ["Bearer t"]);
    }

    #[tokio::test]
    async fn api_key_query_is_appended_last() {
        let mut request = draft("https://x/a");
        request.params = vec![kv("p", "1", true)];
        request.auth = Auth::ApiKey {
            key: "api_key".into(),
            value: "s".into(),
            location: ApiKeyLocation::Query,
        };
        let built = build(&request).await.unwrap();
        assert_eq!(built.url().as_str(), "https://x/a?p=1&api_key=s");
    }

    #[tokio::test]
    async fn method_and_timeout_are_applied() {
        let mut request = draft("https://x");
        request.method = HttpMethod::Patch;
        let built = build_request(&Client::new(), &request, 1500).await.unwrap();
        assert_eq!(built.method(), Method::PATCH);
        assert_eq!(built.timeout(), Some(&Duration::from_millis(1500)));
        let no_timeout = build(&request).await.unwrap();
        assert_eq!(no_timeout.timeout(), None);
    }

    #[tokio::test]
    async fn json_body_sets_its_content_type_unless_one_is_given() {
        let mut request = draft("https://x");
        request.body = RequestBody::Json {
            text: "{\"a\":1}".into(),
        };
        let built = build(&request).await.unwrap();
        assert_eq!(body_text(&built), "{\"a\":1}");
        assert_eq!(header_values(&built, "content-type"), [JSON]);

        request.headers = vec![kv("Content-Type", "application/vnd.api+json", true)];
        let built = build(&request).await.unwrap();
        assert_eq!(
            header_values(&built, "content-type"),
            ["application/vnd.api+json"]
        );
    }

    #[tokio::test]
    async fn raw_body_uses_its_content_type_field() {
        let mut request = draft("https://x");
        request.body = RequestBody::Raw {
            text: "<a/>".into(),
            content_type: "application/xml".into(),
        };
        let built = build(&request).await.unwrap();
        assert_eq!(body_text(&built), "<a/>");
        assert_eq!(header_values(&built, "content-type"), ["application/xml"]);

        request.body = RequestBody::Raw {
            text: "x".into(),
            content_type: " ".into(),
        };
        assert!(header_values(&build(&request).await.unwrap(), "content-type").is_empty());

        request.body = RequestBody::Raw {
            text: "x".into(),
            content_type: "bad\nvalue".into(),
        };
        assert_eq!(
            field(&build(&request).await.unwrap_err()),
            "body.contentType"
        );
    }

    #[tokio::test]
    async fn form_body_encodes_enabled_fields() {
        let mut request = draft("https://x");
        request.body = RequestBody::FormUrlEncoded {
            fields: vec![
                kv("name", "a b", true),
                kv("off", "x", false),
                kv("", "", true),
                kv("sym", "&=ç", true),
            ],
        };
        let built = build(&request).await.unwrap();
        assert_eq!(body_text(&built), "name=a+b&sym=%26%3D%C3%A7");
        assert_eq!(header_values(&built, "content-type"), [FORM]);
    }

    #[tokio::test]
    async fn multipart_replaces_manual_content_type_with_the_boundary() {
        let mut request = draft("https://x");
        request.headers = vec![kv("Content-Type", "text/plain", true)];
        request.body = RequestBody::Multipart {
            parts: vec![MultipartPart::Text {
                key: "a".into(),
                value: "b".into(),
                enabled: true,
            }],
        };
        let built = build(&request).await.unwrap();
        let content_type = header_values(&built, "content-type");
        assert_eq!(content_type.len(), 1);
        assert!(content_type[0].starts_with("multipart/form-data; boundary="));
    }

    #[tokio::test]
    async fn missing_files_report_their_field() {
        let mut request = draft("https://x");
        request.body = RequestBody::Multipart {
            parts: vec![
                MultipartPart::File {
                    key: "off".into(),
                    file_path: "/does/not/exist".into(),
                    enabled: false,
                },
                MultipartPart::File {
                    key: "f".into(),
                    file_path: "/does/not/exist".into(),
                    enabled: true,
                },
            ],
        };
        let error = build(&request).await.unwrap_err();
        assert_eq!(error.code, ErrorCode::Io);
        assert_eq!(field(&error), "body.parts.1.filePath");
        assert!(!error.message.contains("/does"));

        request.body = RequestBody::Binary {
            file_path: Some("/does/not/exist".into()),
        };
        let error = build(&request).await.unwrap_err();
        assert_eq!(error.code, ErrorCode::Io);
        assert_eq!(field(&error), "body.filePath");

        request.body = RequestBody::Binary { file_path: None };
        let error = build(&request).await.unwrap_err();
        assert_eq!(error.code, ErrorCode::Validation);
        assert_eq!(field(&error), "body.filePath");
    }

    #[tokio::test]
    async fn binary_body_defaults_to_octet_stream() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("data.bin");
        std::fs::write(&path, [1u8, 2, 3]).unwrap();
        let mut request = draft("https://x");
        request.body = RequestBody::Binary {
            file_path: Some(path.to_string_lossy().into_owned()),
        };
        let built = build(&request).await.unwrap();
        assert_eq!(header_values(&built, "content-type"), [OCTET_STREAM]);
        assert!(built.body().is_some());
    }
}
