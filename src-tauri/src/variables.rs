//! `{{name}}` variable resolution (ADR-0007).
//!
//! Grammar: `{{`, optional ASCII whitespace, a name of one or more
//! `[A-Za-z0-9_.-]` characters, optional ASCII whitespace, `}}`. Names are
//! case-sensitive. Text that starts with `{{` but does not match stays
//! literal and is not reported. Scanning is left to right; when a `{{` does
//! not start a reference, one `{` is emitted and scanning continues after
//! it, so `{{{a}}}` becomes `{` + value + `}`. Resolution is a single pass:
//! inserted values are never scanned again.
//!
//! The frontend tokenizer (`src/lib/variables/tokenize.ts`) follows the same
//! grammar for highlighting only. Nothing here logs names or values.

use std::collections::{HashMap, HashSet};

use crate::models::request::{Auth, KeyValue, MultipartPart, RequestBody, RequestDraft};

/// Values available for resolution (the enabled variables of the selected
/// environment).
#[derive(Clone, Default, PartialEq, Eq)]
pub struct Variables(HashMap<String, String>);

impl Variables {
    /// No active environment: nothing resolves.
    pub fn empty() -> Self {
        Self::default()
    }

    /// Builds the map from `(key, value)` pairs; with duplicate keys the last
    /// one wins.
    pub fn from_pairs(pairs: impl IntoIterator<Item = (String, String)>) -> Self {
        Self(pairs.into_iter().collect())
    }

    pub fn get(&self, name: &str) -> Option<&str> {
        self.0.get(name).map(String::as_str)
    }
}

/// A resolved value and the names that had no variable, each once, in order
/// of first occurrence.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Resolution<T> {
    pub value: T,
    pub unresolved: Vec<String>,
}

/// Ordered set of names, deduplicated by first occurrence.
#[derive(Default)]
struct NameList {
    seen: HashSet<String>,
    names: Vec<String>,
}

impl NameList {
    fn push(&mut self, name: &str) {
        if self.seen.insert(name.to_owned()) {
            self.names.push(name.to_owned());
        }
    }
}

fn is_name_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'.')
}

/// True when `name` can be referenced as `{{name}}`: one or more
/// `[A-Za-z0-9_.-]` characters and nothing else. Environment variable keys
/// are checked with this function so every stored key is resolvable.
pub fn is_valid_name(name: &str) -> bool {
    !name.is_empty() && name.bytes().all(is_name_byte)
}

/// If `s` starts with a reference, returns its name and byte length.
fn parse_reference(s: &str) -> Option<(&str, usize)> {
    let bytes = s.as_bytes();
    if !s.starts_with("{{") {
        return None;
    }
    let mut i = 2;
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    let name_start = i;
    while i < bytes.len() && is_name_byte(bytes[i]) {
        i += 1;
    }
    if i == name_start {
        return None;
    }
    let name_end = i;
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    if !s[i..].starts_with("}}") {
        return None;
    }
    // Every byte consumed is ASCII, so these are char boundaries.
    Some((&s[name_start..name_end], i + 2))
}

/// A piece of scanned input.
enum Piece<'a> {
    Text(&'a str),
    /// `name` is the trimmed name, `raw` the whole `{{ ... }}` text.
    Reference {
        name: &'a str,
        raw: &'a str,
    },
}

/// Calls `on_piece` for each piece of `input`, in order.
fn scan<'a>(input: &'a str, mut on_piece: impl FnMut(Piece<'a>)) {
    let mut i = 0;
    while let Some(offset) = input[i..].find("{{") {
        let start = i + offset;
        if start > i {
            on_piece(Piece::Text(&input[i..start]));
        }
        match parse_reference(&input[start..]) {
            Some((name, len)) => {
                on_piece(Piece::Reference {
                    name,
                    raw: &input[start..start + len],
                });
                i = start + len;
            }
            None => {
                // `{` is one byte, so `start + 1` is a char boundary.
                on_piece(Piece::Text(&input[start..start + 1]));
                i = start + 1;
            }
        }
    }
    if i < input.len() {
        on_piece(Piece::Text(&input[i..]));
    }
}

fn resolve_into(input: &str, vars: &Variables, unresolved: &mut NameList) -> String {
    let mut out = String::with_capacity(input.len());
    scan(input, |piece| match piece {
        Piece::Text(text) => out.push_str(text),
        Piece::Reference { name, raw } => match vars.get(name) {
            Some(value) => out.push_str(value),
            None => {
                unresolved.push(name);
                out.push_str(raw);
            }
        },
    });
    out
}

fn resolve_rows(rows: &[KeyValue], r: &mut impl FnMut(&str) -> String) -> Vec<KeyValue> {
    rows.iter()
        .map(|row| KeyValue {
            key: r(&row.key),
            value: r(&row.value),
            enabled: row.enabled,
        })
        .collect()
}

/// Resolves the references in one string.
pub fn resolve_str(input: &str, vars: &Variables) -> Resolution<String> {
    let mut unresolved = NameList::default();
    let value = resolve_into(input, vars, &mut unresolved);
    Resolution {
        value,
        unresolved: unresolved.names,
    }
}

/// Applies `transform` to the text around `{{name}}` references and keeps
/// each reference exactly as written (used by cURL export to encode URLs
/// without encoding the references).
pub fn map_text(input: &str, mut transform: impl FnMut(&str) -> String) -> String {
    let mut out = String::with_capacity(input.len());
    scan(input, |piece| match piece {
        Piece::Text(text) => out.push_str(&transform(text)),
        Piece::Reference { raw, .. } => out.push_str(raw),
    });
    out
}

/// Names referenced in `input`, each once, in order of first occurrence.
pub fn references(input: &str) -> Vec<String> {
    let mut names = NameList::default();
    scan(input, |piece| {
        if let Piece::Reference { name, .. } = piece {
            names.push(name);
        }
    });
    names.names
}

/// Resolves every field listed in ADR-0007: URL, params, headers, JSON/raw
/// body text, form fields, multipart text parts and part keys, and all auth
/// fields. Not resolved: method, flags, raw `contentType`, file paths, API
/// key location. Disabled rows are resolved too (only enabled rows are sent).
pub fn resolve_draft(draft: &RequestDraft, vars: &Variables) -> Resolution<RequestDraft> {
    let mut unresolved = NameList::default();
    let mut r = |s: &str| resolve_into(s, vars, &mut unresolved);

    let url = r(&draft.url);
    let params = resolve_rows(&draft.params, &mut r);
    let headers = resolve_rows(&draft.headers, &mut r);

    let body = match &draft.body {
        RequestBody::None {} => RequestBody::None {},
        RequestBody::Json { text } => RequestBody::Json { text: r(text) },
        RequestBody::Raw { text, content_type } => RequestBody::Raw {
            text: r(text),
            content_type: content_type.clone(),
        },
        RequestBody::FormUrlEncoded { fields } => RequestBody::FormUrlEncoded {
            fields: resolve_rows(fields, &mut r),
        },
        RequestBody::Multipart { parts } => RequestBody::Multipart {
            parts: parts
                .iter()
                .map(|part| match part {
                    MultipartPart::Text {
                        key,
                        value,
                        enabled,
                    } => MultipartPart::Text {
                        key: r(key),
                        value: r(value),
                        enabled: *enabled,
                    },
                    MultipartPart::File {
                        key,
                        file_path,
                        enabled,
                    } => MultipartPart::File {
                        key: r(key),
                        file_path: file_path.clone(),
                        enabled: *enabled,
                    },
                })
                .collect(),
        },
        RequestBody::Binary { file_path } => RequestBody::Binary {
            file_path: file_path.clone(),
        },
    };

    let auth = match &draft.auth {
        Auth::None {} => Auth::None {},
        Auth::Basic { username, password } => Auth::Basic {
            username: r(username),
            password: r(password),
        },
        Auth::Bearer { token } => Auth::Bearer { token: r(token) },
        Auth::ApiKey {
            key,
            value,
            location,
        } => Auth::ApiKey {
            key: r(key),
            value: r(value),
            location: *location,
        },
    };

    Resolution {
        value: RequestDraft {
            method: draft.method,
            url,
            params,
            headers,
            body,
            auth,
            description: draft.description.clone(),
        },
        unresolved: unresolved.names,
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn map_text_keeps_references() {
        let upper = |text: &str| text.to_uppercase();
        assert_eq!(map_text("a{{x}}b{{ y }}c", upper), "A{{x}}B{{ y }}C");
        assert_eq!(map_text("{{bad name}}", upper), "{{BAD NAME}}");
        assert_eq!(map_text("", upper), "");
    }

    use super::*;
    use crate::models::request::{ApiKeyLocation, HttpMethod};

    fn vars(pairs: &[(&str, &str)]) -> Variables {
        Variables::from_pairs(
            pairs
                .iter()
                .map(|(k, v)| ((*k).to_owned(), (*v).to_owned())),
        )
    }

    fn resolve(input: &str, pairs: &[(&str, &str)]) -> (String, Vec<String>) {
        let resolution = resolve_str(input, &vars(pairs));
        (resolution.value, resolution.unresolved)
    }

    fn kv(key: &str, value: &str, enabled: bool) -> KeyValue {
        KeyValue {
            key: key.to_owned(),
            value: value.to_owned(),
            enabled,
        }
    }

    #[test]
    fn plain_text_is_unchanged() {
        assert_eq!(
            resolve("https://example.com/a", &[("a", "x")]).0,
            "https://example.com/a"
        );
        assert_eq!(resolve("", &[]).0, "");
    }

    #[test]
    fn resolves_single_and_multiple_references() {
        let pairs = [("host", "example.com"), ("v", "2")];
        assert_eq!(resolve("{{host}}", &pairs).0, "example.com");
        assert_eq!(
            resolve("https://{{host}}/v{{v}}/{{v}}", &pairs),
            ("https://example.com/v2/2".to_owned(), vec![])
        );
    }

    #[test]
    fn ignores_whitespace_inside_braces() {
        let pairs = [("a", "x")];
        assert_eq!(resolve("{{ a }}", &pairs).0, "x");
        assert_eq!(resolve("{{\ta\n}}", &pairs).0, "x");
        assert_eq!(resolve("{{   a}}", &pairs).0, "x");
        assert_eq!(resolve("{{a\r\x0c}}", &pairs).0, "x");
    }

    #[test]
    fn non_ascii_whitespace_is_not_whitespace() {
        assert_eq!(
            resolve("{{\u{a0}a}}", &[("a", "x")]),
            ("{{\u{a0}a}}".to_owned(), vec![])
        );
    }

    #[test]
    fn accepts_the_full_name_alphabet() {
        let pairs = [("api_key-2.prod", "k")];
        assert_eq!(resolve("{{api_key-2.prod}}", &pairs).0, "k");
    }

    #[test]
    fn names_are_case_sensitive() {
        assert_eq!(
            resolve("{{Token}}", &[("token", "t")]),
            ("{{Token}}".to_owned(), vec!["Token".to_owned()])
        );
    }

    #[test]
    fn unknown_names_stay_literal_and_are_reported_once() {
        assert_eq!(
            resolve("{{b}}/{{ a }}/{{b}}/{{c}}", &[("c", "3")]),
            (
                "{{b}}/{{ a }}/{{b}}/3".to_owned(),
                vec!["b".to_owned(), "a".to_owned()]
            )
        );
    }

    #[test]
    fn invalid_forms_stay_literal_and_are_not_reported() {
        let pairs = [("a", "x"), ("b", "y")];
        for input in [
            "{{}}",
            "{{ }}",
            "{{ a b }}",
            "{{a",
            "{{a}",
            "{a}",
            "{{a!}}",
            "}}a{{",
        ] {
            assert_eq!(
                resolve(input, &pairs),
                (input.to_owned(), vec![]),
                "{input}"
            );
        }
    }

    #[test]
    fn triple_braces_resolve_the_inner_reference() {
        assert_eq!(resolve("{{{a}}}", &[("a", "x")]).0, "{x}");
        assert_eq!(resolve("{{{{a}}", &[("a", "x")]).0, "{{x");
    }

    #[test]
    fn values_are_inserted_literally_without_recursion() {
        assert_eq!(
            resolve("{{a}}", &[("a", "{{b}}"), ("b", "y")]),
            ("{{b}}".to_owned(), vec![])
        );
    }

    #[test]
    fn empty_variables_resolve_nothing() {
        let resolution = resolve_str("{{a}}", &Variables::empty());
        assert_eq!(resolution.value, "{{a}}");
        assert_eq!(resolution.unresolved, vec!["a".to_owned()]);
    }

    #[test]
    fn preserves_non_ascii_text() {
        assert_eq!(
            resolve("çğü {{ad}} 🚀{{ yok }}ş", &[("ad", "değer")]),
            ("çğü değer 🚀{{ yok }}ş".to_owned(), vec!["yok".to_owned()])
        );
    }

    #[test]
    fn duplicate_keys_keep_the_last_value() {
        assert_eq!(resolve("{{a}}", &[("a", "1"), ("a", "2")]).0, "2");
    }

    #[test]
    fn is_valid_name_matches_the_resolver() {
        for name in ["a", "api_key-2.prod", "A1", "-", "."] {
            assert!(is_valid_name(name), "{name}");
            let input = format!("{{{{{name}}}}}");
            assert_eq!(resolve(&input, &[(name, "x")]).0, "x", "{name}");
        }
        for name in ["", " a", "a ", "a b", "{a}", "a!", "ç", "a\n"] {
            assert!(!is_valid_name(name), "{name:?}");
        }
    }

    #[test]
    fn references_are_deduplicated_in_order() {
        assert_eq!(
            references("{{b}} {{a}} {{ b }} {{}} {{c}"),
            vec!["b".to_owned(), "a".to_owned()]
        );
    }

    fn full_draft(body: RequestBody, auth: Auth) -> RequestDraft {
        RequestDraft {
            method: HttpMethod::Post,
            url: "{{base}}/users".to_owned(),
            params: vec![kv("{{pk}}", "{{pv}}", true), kv("off", "{{p_off}}", false)],
            headers: vec![kv("{{hk}}", "{{hv}}", true)],
            body,
            auth,
            description: None,
        }
    }

    #[test]
    fn resolves_every_documented_field_and_collects_unresolved_in_order() {
        let draft = full_draft(
            RequestBody::Json {
                text: "{\"id\": \"{{id}}\"}".to_owned(),
            },
            Auth::Basic {
                username: "{{user}}".to_owned(),
                password: "{{pass}}".to_owned(),
            },
        );
        let all = [
            ("base", "https://x"),
            ("pk", "q"),
            ("pv", "1"),
            ("p_off", "0"),
            ("hk", "X-A"),
            ("hv", "b"),
            ("id", "7"),
            ("user", "u"),
            ("pass", "p"),
        ];
        let resolved = resolve_draft(&draft, &vars(&all));
        assert!(resolved.unresolved.is_empty());
        let value = resolved.value;
        assert_eq!(value.method, HttpMethod::Post);
        assert_eq!(value.url, "https://x/users");
        assert_eq!(
            value.params,
            vec![kv("q", "1", true), kv("off", "0", false)]
        );
        assert_eq!(value.headers, vec![kv("X-A", "b", true)]);
        assert_eq!(
            value.body,
            RequestBody::Json {
                text: "{\"id\": \"7\"}".to_owned()
            }
        );
        assert_eq!(
            value.auth,
            Auth::Basic {
                username: "u".to_owned(),
                password: "p".to_owned()
            }
        );

        let none = resolve_draft(&draft, &Variables::empty());
        assert_eq!(none.value, draft);
        assert_eq!(
            none.unresolved,
            [
                "base", "pk", "pv", "p_off", "hk", "hv", "id", "user", "pass"
            ]
            .map(str::to_owned)
            .to_vec()
        );
    }

    #[test]
    fn resolves_raw_text_but_not_content_type() {
        let draft = full_draft(
            RequestBody::Raw {
                text: "{{t}}".to_owned(),
                content_type: "{{t}}".to_owned(),
            },
            Auth::default(),
        );
        let value = resolve_draft(&draft, &vars(&[("t", "x")])).value;
        assert_eq!(
            value.body,
            RequestBody::Raw {
                text: "x".to_owned(),
                content_type: "{{t}}".to_owned()
            }
        );
    }

    #[test]
    fn resolves_form_fields() {
        let draft = full_draft(
            RequestBody::FormUrlEncoded {
                fields: vec![kv("{{k}}", "{{v}}", false)],
            },
            Auth::default(),
        );
        let value = resolve_draft(&draft, &vars(&[("k", "a"), ("v", "b")])).value;
        assert_eq!(
            value.body,
            RequestBody::FormUrlEncoded {
                fields: vec![kv("a", "b", false)]
            }
        );
    }

    #[test]
    fn resolves_multipart_text_and_keys_but_not_file_paths() {
        let draft = full_draft(
            RequestBody::Multipart {
                parts: vec![
                    MultipartPart::Text {
                        key: "{{k}}".to_owned(),
                        value: "{{v}}".to_owned(),
                        enabled: true,
                    },
                    MultipartPart::File {
                        key: "{{k}}".to_owned(),
                        file_path: "/tmp/{{v}}.png".to_owned(),
                        enabled: false,
                    },
                ],
            },
            Auth::default(),
        );
        let value = resolve_draft(&draft, &vars(&[("k", "a"), ("v", "b")])).value;
        assert_eq!(
            value.body,
            RequestBody::Multipart {
                parts: vec![
                    MultipartPart::Text {
                        key: "a".to_owned(),
                        value: "b".to_owned(),
                        enabled: true,
                    },
                    MultipartPart::File {
                        key: "a".to_owned(),
                        file_path: "/tmp/{{v}}.png".to_owned(),
                        enabled: false,
                    },
                ]
            }
        );
    }

    #[test]
    fn does_not_resolve_binary_file_paths() {
        let body = RequestBody::Binary {
            file_path: Some("/tmp/{{v}}".to_owned()),
        };
        let draft = full_draft(body.clone(), Auth::default());
        let resolved = resolve_draft(&draft, &vars(&[("v", "b")]));
        assert_eq!(resolved.value.body, body);
    }

    #[test]
    fn resolves_bearer_and_api_key_auth() {
        let bearer = full_draft(
            RequestBody::default(),
            Auth::Bearer {
                token: "{{t}}".to_owned(),
            },
        );
        assert_eq!(
            resolve_draft(&bearer, &vars(&[("t", "abc")])).value.auth,
            Auth::Bearer {
                token: "abc".to_owned()
            }
        );

        let api_key = full_draft(
            RequestBody::default(),
            Auth::ApiKey {
                key: "{{k}}".to_owned(),
                value: "{{v}}".to_owned(),
                location: ApiKeyLocation::Query,
            },
        );
        assert_eq!(
            resolve_draft(&api_key, &vars(&[("k", "api_key"), ("v", "s")]))
                .value
                .auth,
            Auth::ApiKey {
                key: "api_key".to_owned(),
                value: "s".to_owned(),
                location: ApiKeyLocation::Query,
            }
        );
    }
}
