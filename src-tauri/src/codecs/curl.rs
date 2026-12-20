//! cURL import and export (ADR-0010, `ipc-contracts.md#import-and-export`).
//!
//! Commands and drafts can contain secrets (ADR-0008): nothing here logs
//! them, and errors and warnings name options only, never values.

use crate::error::{AppError, ErrorCode};
use crate::http::build::{encode_form_component, encode_query_component};
use crate::models::curl::CurlImport;
use crate::models::request::{
    ApiKeyLocation, Auth, HttpMethod, KeyValue, MultipartPart, RequestBody, RequestDraft,
};
use crate::variables::map_text;

/// Longest command `import` accepts.
pub const MAX_COMMAND_BYTES: usize = 1024 * 1024;

const JSON: &str = "application/json";
const FORM: &str = "application/x-www-form-urlencoded";

fn parse_error(message: &str) -> AppError {
    AppError::new(ErrorCode::Parse, message)
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DataMode {
    /// `-d`, `--data`, `--data-ascii`: `@file` reads a file.
    Ascii,
    /// `--data-raw`: `@` is literal.
    Raw,
    /// `--data-binary`: `@file` reads a file.
    Binary,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Opt {
    Url,
    Request,
    Header,
    Data(DataMode),
    DataUrlencode,
    Form,
    FormString,
    User,
    Get,
    Head,
    UserAgent,
    Referer,
    Cookie,
    /// Accepted and ignored without a warning.
    Silent,
    /// Ignored with a warning; takes a value.
    IgnoredWithValue,
}

impl Opt {
    fn takes_value(self) -> bool {
        !matches!(self, Opt::Get | Opt::Head | Opt::Silent)
    }
}

fn long_option(name: &str) -> Option<Opt> {
    Some(match name {
        "url" => Opt::Url,
        "request" => Opt::Request,
        "header" => Opt::Header,
        "data" | "data-ascii" => Opt::Data(DataMode::Ascii),
        "data-raw" => Opt::Data(DataMode::Raw),
        "data-binary" => Opt::Data(DataMode::Binary),
        "data-urlencode" => Opt::DataUrlencode,
        "form" => Opt::Form,
        "form-string" => Opt::FormString,
        "user" => Opt::User,
        "get" => Opt::Get,
        "head" => Opt::Head,
        "user-agent" => Opt::UserAgent,
        "referer" => Opt::Referer,
        "cookie" => Opt::Cookie,
        "location" | "insecure" | "silent" | "show-error" | "verbose" | "include"
        | "compressed" | "fail" | "progress-bar" => Opt::Silent,
        "output" | "max-time" | "connect-timeout" | "write-out" | "retry" | "proxy"
        | "cookie-jar" | "cacert" | "cert" | "key" | "resolve" | "upload-file" => {
            Opt::IgnoredWithValue
        }
        _ => return None,
    })
}

fn short_option(flag: char) -> Option<Opt> {
    Some(match flag {
        'X' => Opt::Request,
        'H' => Opt::Header,
        'd' => Opt::Data(DataMode::Ascii),
        'F' => Opt::Form,
        'u' => Opt::User,
        'G' => Opt::Get,
        'I' => Opt::Head,
        'A' => Opt::UserAgent,
        'e' => Opt::Referer,
        'b' => Opt::Cookie,
        'L' | 'k' | 's' | 'S' | 'v' | 'i' | 'f' | '#' => Opt::Silent,
        'o' | 'm' | 'w' | 'x' | 'c' | 'T' => Opt::IgnoredWithValue,
        _ => return None,
    })
}

enum Data {
    Text(String),
    File(String),
}

#[derive(Default)]
struct Parsed {
    method: Option<String>,
    urls: Vec<String>,
    headers: Vec<KeyValue>,
    data: Vec<Data>,
    form: Vec<MultipartPart>,
    user: Option<String>,
    get: bool,
    head: bool,
    warnings: Vec<String>,
}

fn row(key: &str, value: &str) -> KeyValue {
    KeyValue {
        key: key.to_owned(),
        value: value.to_owned(),
        enabled: true,
    }
}

impl Parsed {
    fn warn(&mut self, message: String) {
        if !self.warnings.contains(&message) {
            self.warnings.push(message);
        }
    }

    fn apply(&mut self, opt: Opt, display: &str, value: Option<String>) {
        let value = value.unwrap_or_default();
        match opt {
            Opt::Url => self.urls.push(value),
            Opt::Request => self.method = Some(value),
            Opt::Header => match value.split_once(':') {
                Some((name, rest)) if !name.trim().is_empty() => {
                    self.headers.push(row(name.trim(), rest.trim_start()));
                }
                _ => self.warn("Ignored a header without a name and a colon.".to_owned()),
            },
            Opt::Data(mode) => match value.strip_prefix('@') {
                Some(path) if mode != DataMode::Raw => self.data.push(Data::File(path.to_owned())),
                _ => self.data.push(Data::Text(value)),
            },
            Opt::DataUrlencode => self.data.push(Data::Text(urlencode_data(&value))),
            Opt::Form | Opt::FormString => match value.split_once('=') {
                Some((key, content)) => self.form.push(form_part(opt, key, content)),
                None => self.warn(format!("Ignored a {display} value without '='.")),
            },
            Opt::User => self.user = Some(value),
            Opt::Get => self.get = true,
            Opt::Head => self.head = true,
            Opt::UserAgent => self.headers.push(row("User-Agent", &value)),
            Opt::Referer => self.headers.push(row("Referer", &value)),
            Opt::Cookie => {
                if value.contains('=') {
                    self.headers.push(row("Cookie", &value));
                } else {
                    self.warn(format!("Ignored {display}: cookie files are not imported."));
                }
            }
            Opt::Silent => {}
            Opt::IgnoredWithValue => self.warn(format!("Ignored option {display}.")),
        }
    }
}

fn urlencode_data(value: &str) -> String {
    match value.split_once('=') {
        Some(("", content)) => encode_form_component(content),
        Some((name, content)) => format!("{name}={}", encode_form_component(content)),
        None => encode_form_component(value),
    }
}

fn form_part(opt: Opt, key: &str, content: &str) -> MultipartPart {
    if opt == Opt::Form
        && let Some(path) = content
            .strip_prefix('@')
            .or_else(|| content.strip_prefix('<'))
    {
        let path = [";type=", ";filename=", ";headers="]
            .iter()
            .filter_map(|marker| path.find(marker))
            .min()
            .map_or(path, |end| &path[..end]);
        return MultipartPart::File {
            key: key.to_owned(),
            file_path: path.to_owned(),
            enabled: true,
        };
    }
    MultipartPart::Text {
        key: key.to_owned(),
        value: content.to_owned(),
        enabled: true,
    }
}

fn tokenize(command: &str) -> Result<Vec<String>, AppError> {
    if command.len() > MAX_COMMAND_BYTES {
        return Err(AppError::validation("command", "The command is too long."));
    }
    let mut words = shell_words::split(command)
        .map_err(|_| parse_error("The command has unbalanced quotes."))?;
    if words.first().is_some_and(|word| word == "$") {
        words.remove(0);
    }
    if words.first().is_none_or(|word| word != "curl") {
        return Err(parse_error("The command must start with curl."));
    }
    words.remove(0);
    Ok(words)
}

fn parse_words(words: Vec<String>) -> Result<Parsed, AppError> {
    let mut parsed = Parsed::default();
    let mut words = words.into_iter();
    let mut only_urls = false;
    let missing = |display: &str| parse_error(&format!("The option {display} needs a value."));

    while let Some(word) = words.next() {
        if only_urls || word == "-" || !word.starts_with('-') {
            parsed.urls.push(word);
            continue;
        }
        if word == "--" {
            only_urls = true;
            continue;
        }
        if let Some(long) = word.strip_prefix("--") {
            let (name, inline) = match long.split_once('=') {
                Some((name, value)) => (name, Some(value.to_owned())),
                None => (long, None),
            };
            let display = format!("--{name}");
            let Some(opt) = long_option(name) else {
                parsed.warn(format!("Ignored unsupported option {display}."));
                continue;
            };
            let value = if opt.takes_value() {
                Some(match inline {
                    Some(value) => value,
                    None => words.next().ok_or_else(|| missing(&display))?,
                })
            } else {
                None
            };
            parsed.apply(opt, &display, value);
            continue;
        }

        // Short options: `-X POST`, `-XPOST`, `-sSL`, `-sXPOST`.
        let flags = &word[1..];
        for (index, flag) in flags.char_indices() {
            let display = format!("-{flag}");
            let Some(opt) = short_option(flag) else {
                parsed.warn(format!("Ignored unsupported option {display}."));
                continue;
            };
            if opt.takes_value() {
                let rest = &flags[index + flag.len_utf8()..];
                let value = if rest.is_empty() {
                    words.next().ok_or_else(|| missing(&display))?
                } else {
                    rest.to_owned()
                };
                parsed.apply(opt, &display, Some(value));
                break;
            }
            parsed.apply(opt, &display, None);
        }
    }
    Ok(parsed)
}

/// Splits a query string into raw (not decoded) rows.
fn query_rows(query: &str) -> Vec<KeyValue> {
    query
        .split('&')
        .filter(|pair| !pair.is_empty())
        .map(|pair| match pair.split_once('=') {
            Some((key, value)) => row(key, value),
            None => row(pair, ""),
        })
        .collect()
}

fn hex_value(byte: u8) -> Option<u8> {
    char::from(byte)
        .to_digit(16)
        .and_then(|digit| u8::try_from(digit).ok())
}

/// `application/x-www-form-urlencoded` decoding; `None` if the result is not
/// UTF-8.
fn form_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < bytes.len() => {
                match (hex_value(bytes[i + 1]), hex_value(bytes[i + 2])) {
                    (Some(high), Some(low)) => {
                        out.push(high * 16 + low);
                        i += 2;
                    }
                    _ => out.push(b'%'),
                }
            }
            byte => out.push(byte),
        }
        i += 1;
    }
    String::from_utf8(out).ok()
}

fn form_fields(text: &str) -> Option<Vec<KeyValue>> {
    text.split('&')
        .filter(|pair| !pair.is_empty())
        .map(|pair| {
            let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
            Some(row(&form_decode(key)?, &form_decode(value)?))
        })
        .collect()
}

fn content_type(headers: &[KeyValue]) -> Option<&str> {
    headers
        .iter()
        .rev()
        .find(|header| header.key.eq_ignore_ascii_case("content-type"))
        .map(|header| header.value.as_str())
}

fn text_body(text: String, headers: &[KeyValue]) -> RequestBody {
    match content_type(headers) {
        Some(kind) if kind.to_ascii_lowercase().contains("json") => RequestBody::Json { text },
        Some(kind) if !kind.to_ascii_lowercase().starts_with(FORM) => RequestBody::Raw {
            text,
            content_type: kind.to_owned(),
        },
        kind => {
            let trimmed = text.trim_start();
            if kind.is_none() && (trimmed.starts_with('{') || trimmed.starts_with('[')) {
                return RequestBody::Json { text };
            }
            match form_fields(&text) {
                Some(fields) => RequestBody::FormUrlEncoded { fields },
                None => RequestBody::Raw {
                    text,
                    content_type: "text/plain".to_owned(),
                },
            }
        }
    }
}

fn parse_method(name: &str) -> Result<HttpMethod, AppError> {
    HttpMethod::ALL
        .into_iter()
        .find(|method| method.as_str().eq_ignore_ascii_case(name))
        .ok_or_else(|| parse_error("The request method is not supported."))
}

/// Turns a cURL command into a draft plus warnings for ignored options.
pub fn import(command: &str) -> Result<CurlImport, AppError> {
    let mut parsed = parse_words(tokenize(command)?)?;

    let Some(first_url) = parsed.urls.first().cloned() else {
        return Err(parse_error("The command has no URL."));
    };
    if parsed.urls.len() > 1 {
        parsed.warn("Only the first URL was imported.".to_owned());
    }
    let mut url = if first_url.contains("://") {
        first_url
    } else {
        format!("http://{first_url}")
    };
    let fragment = url.find('#').map(|index| url.split_off(index));
    let mut params = match url.find('?') {
        Some(index) => {
            let query = url.split_off(index);
            query_rows(&query[1..])
        }
        None => Vec::new(),
    };
    if let Some(fragment) = fragment {
        url.push_str(&fragment);
    }

    let mut headers = std::mem::take(&mut parsed.headers);
    let texts: Vec<String> = parsed
        .data
        .iter()
        .filter_map(|data| match data {
            Data::Text(text) => Some(text.clone()),
            Data::File(_) => None,
        })
        .collect();
    let files: Vec<&String> = parsed
        .data
        .iter()
        .filter_map(|data| match data {
            Data::File(path) => Some(path),
            Data::Text(_) => None,
        })
        .collect();

    let mut body = RequestBody::None {};
    if !parsed.form.is_empty() {
        if !parsed.data.is_empty() {
            parsed.warn("Ignored --data because --form is used.".to_owned());
        }
        body = RequestBody::Multipart {
            parts: std::mem::take(&mut parsed.form),
        };
    } else if parsed.get {
        if !files.is_empty() {
            parsed.warn("Ignored data read from files.".to_owned());
        }
        params.extend(query_rows(&texts.join("&")));
    } else if files.len() == 1 && texts.is_empty() {
        body = RequestBody::Binary {
            file_path: Some(files[0].clone()),
        };
    } else {
        if !files.is_empty() {
            parsed.warn("Ignored data read from files.".to_owned());
        }
        if !texts.is_empty() {
            body = text_body(texts.join("&"), &headers);
        }
    }

    let method = match &parsed.method {
        Some(name) => parse_method(name)?,
        None if parsed.head => HttpMethod::Head,
        None if parsed.get => HttpMethod::Get,
        None if !matches!(body, RequestBody::None {}) => HttpMethod::Post,
        None => HttpMethod::Get,
    };

    let auth = match parsed.user.take() {
        Some(user) => {
            let (username, password) = user.split_once(':').unwrap_or((&user, ""));
            Auth::Basic {
                username: username.to_owned(),
                password: password.to_owned(),
            }
        }
        None => bearer_from_headers(&mut headers),
    };

    Ok(CurlImport {
        draft: RequestDraft {
            method,
            url,
            params,
            headers,
            body,
            auth,
            description: None,
        },
        warnings: parsed.warnings,
    })
}

/// A single `Authorization: Bearer …` header becomes bearer auth (so an
/// exported command imports back to the same draft).
fn bearer_from_headers(headers: &mut Vec<KeyValue>) -> Auth {
    let matching: Vec<usize> = headers
        .iter()
        .enumerate()
        .filter(|(_, header)| header.key.eq_ignore_ascii_case("authorization"))
        .map(|(index, _)| index)
        .collect();
    let [index] = matching[..] else {
        return Auth::None {};
    };
    let value = &headers[index].value;
    let Some(token) = value
        .get(..7)
        .filter(|scheme| scheme.eq_ignore_ascii_case("bearer "))
        .map(|_| value[7..].to_owned())
    else {
        return Auth::None {};
    };
    headers.remove(index);
    Auth::Bearer { token }
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/// POSIX single-quote quoting: `'` becomes `'\''`.
pub fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', r"'\''"))
}

fn active(rows: &[KeyValue]) -> impl Iterator<Item = &KeyValue> {
    rows.iter()
        .filter(|row| row.enabled && !(row.key.is_empty() && row.value.is_empty()))
}

fn query_pair(key: &str, value: &str) -> String {
    let key = map_text(key, encode_query_component);
    if value.is_empty() {
        key
    } else {
        format!("{key}={}", map_text(value, encode_query_component))
    }
}

fn export_url(draft: &RequestDraft, auth_query: Option<(&str, &str)>) -> String {
    let raw = draft.url.trim();
    let (base, fragment) = match raw.find('#') {
        Some(index) => (&raw[..index], &raw[index..]),
        None => (raw, ""),
    };
    let mut pairs: Vec<String> = active(&draft.params)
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
    url.push_str(fragment);
    url
}

/// The draft as a single-line POSIX shell `curl` command that sends what
/// Send would send (without the client's default headers).
pub fn export(draft: &RequestDraft) -> String {
    let mut user = None;
    let mut auth_header: Option<(String, String)> = None;
    let mut auth_query = None;
    match &draft.auth {
        Auth::None {} => {}
        Auth::Basic { username, password } => user = Some(format!("{username}:{password}")),
        Auth::Bearer { token } => {
            auth_header = Some(("Authorization".to_owned(), format!("Bearer {token}")));
        }
        Auth::ApiKey {
            key,
            value,
            location,
        } => {
            if !key.is_empty() {
                match location {
                    ApiKeyLocation::Header => auth_header = Some((key.clone(), value.clone())),
                    ApiKeyLocation::Query => auth_query = Some((key.as_str(), value.as_str())),
                }
            }
        }
    }
    // Send replaces manual headers with the auth header's name.
    let replaced: Option<&str> = match (&auth_header, &user) {
        (Some((name, _)), _) => Some(name.as_str()),
        (None, Some(_)) => Some("Authorization"),
        (None, None) => None,
    };

    let mut args: Vec<String> = vec!["curl".to_owned()];
    match draft.method {
        HttpMethod::Get => {}
        HttpMethod::Head => args.push("--head".to_owned()),
        other => {
            args.push("-X".to_owned());
            args.push(other.as_str().to_owned());
        }
    }
    args.push(shell_quote(&export_url(draft, auth_query)));

    let mut headers: Vec<(String, String)> = draft
        .headers
        .iter()
        .filter(|row| row.enabled && !row.key.is_empty())
        .filter(|row| replaced.is_none_or(|name| !row.key.eq_ignore_ascii_case(name)))
        .map(|row| (row.key.clone(), row.value.clone()))
        .collect();
    if let Some(header) = auth_header {
        headers.push(header);
    }
    let has_content_type = headers
        .iter()
        .any(|(name, _)| name.eq_ignore_ascii_case("content-type"));

    let mut body_args: Vec<String> = Vec::new();
    match &draft.body {
        RequestBody::None {} => {}
        RequestBody::Json { text } => {
            if !has_content_type {
                headers.push(("Content-Type".to_owned(), JSON.to_owned()));
            }
            body_args.extend(["--data-raw".to_owned(), shell_quote(text)]);
        }
        RequestBody::Raw { text, content_type } => {
            let content_type = content_type.trim();
            if !has_content_type && !content_type.is_empty() {
                headers.push(("Content-Type".to_owned(), content_type.to_owned()));
            }
            body_args.extend(["--data-raw".to_owned(), shell_quote(text)]);
        }
        RequestBody::FormUrlEncoded { fields } => {
            let encoded = active(fields)
                .map(|row| {
                    format!(
                        "{}={}",
                        map_text(&row.key, encode_form_component),
                        map_text(&row.value, encode_form_component)
                    )
                })
                .collect::<Vec<_>>()
                .join("&");
            body_args.extend(["--data-raw".to_owned(), shell_quote(&encoded)]);
        }
        RequestBody::Multipart { parts } => {
            for part in parts {
                match part {
                    MultipartPart::Text {
                        key,
                        value,
                        enabled: true,
                    } => body_args.extend([
                        "--form-string".to_owned(),
                        shell_quote(&format!("{key}={value}")),
                    ]),
                    MultipartPart::File {
                        key,
                        file_path,
                        enabled: true,
                    } => body_args
                        .extend(["-F".to_owned(), shell_quote(&format!("{key}=@{file_path}"))]),
                    _ => {}
                }
            }
        }
        RequestBody::Binary { file_path } => {
            if let Some(path) = file_path {
                body_args.extend(["--data-binary".to_owned(), shell_quote(&format!("@{path}"))]);
            }
        }
    }

    for (name, value) in headers {
        args.push("-H".to_owned());
        args.push(shell_quote(&format!("{name}: {value}")));
    }
    if let Some(user) = user {
        args.push("-u".to_owned());
        args.push(shell_quote(&user));
    }
    args.extend(body_args);
    args.join(" ")
}

#[cfg(test)]
#[path = "curl_tests.rs"]
mod tests;
