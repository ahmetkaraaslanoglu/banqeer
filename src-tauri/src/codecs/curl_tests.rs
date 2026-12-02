//! Tests for `codecs::curl`.

use super::*;

fn kv(key: &str, value: &str) -> KeyValue {
    row(key, value)
}

fn imported(command: &str) -> CurlImport {
    match import(command) {
        Ok(result) => result,
        Err(error) => panic!("import failed: {}", error.message),
    }
}

fn draft_of(command: &str) -> RequestDraft {
    imported(command).draft
}

fn error_code(command: &str) -> ErrorCode {
    match import(command) {
        Ok(_) => panic!("expected an error"),
        Err(error) => error.code,
    }
}

// --- import: basics ---------------------------------------------------------

#[test]
fn simple_get_with_query_params() {
    let result = imported("curl 'https://api.example.com/users?page=2&q=a%20b&flag#top'");
    assert!(result.warnings.is_empty());
    let draft = result.draft;
    assert_eq!(draft.method, HttpMethod::Get);
    assert_eq!(draft.url, "https://api.example.com/users#top");
    assert_eq!(
        draft.params,
        vec![kv("page", "2"), kv("q", "a%20b"), kv("flag", "")]
    );
    assert_eq!(draft.body, RequestBody::None {});
    assert_eq!(draft.auth, Auth::None {});
}

#[test]
fn prompt_line_continuations_and_missing_scheme() {
    let draft = draft_of("$ curl \\\n  -H 'Accept: text/plain' \\\n  example.com/x");
    assert_eq!(draft.url, "http://example.com/x");
    assert_eq!(draft.headers, vec![kv("Accept", "text/plain")]);
}

#[test]
fn method_forms() {
    assert_eq!(draft_of("curl -X PUT https://x").method, HttpMethod::Put);
    assert_eq!(
        draft_of("curl -XDELETE https://x").method,
        HttpMethod::Delete
    );
    assert_eq!(
        draft_of("curl --request=patch https://x").method,
        HttpMethod::Patch
    );
    assert_eq!(
        draft_of("curl --request options https://x").method,
        HttpMethod::Options
    );
    assert_eq!(draft_of("curl -I https://x").method, HttpMethod::Head);
    assert_eq!(draft_of("curl --head https://x").method, HttpMethod::Head);
    assert_eq!(draft_of("curl -X GET -I https://x").method, HttpMethod::Get);
    assert_eq!(draft_of("curl -d a=1 https://x").method, HttpMethod::Post);
    assert_eq!(draft_of("curl -sSL https://x").method, HttpMethod::Get);
    assert_eq!(draft_of("curl -sXPOST https://x").method, HttpMethod::Post);
    assert_eq!(draft_of("curl --url https://y").url, "https://y");
}

#[test]
fn headers_and_header_shortcuts() {
    let result = imported(concat!(
        "curl https://x -H 'X-One: 1' --header='X-Two:2' -H 'Broken' ",
        "-A 'agent/1' -e https://ref -b 'a=1; b=2' -b cookies.txt"
    ));
    assert_eq!(
        result.draft.headers,
        vec![
            kv("X-One", "1"),
            kv("X-Two", "2"),
            kv("User-Agent", "agent/1"),
            kv("Referer", "https://ref"),
            kv("Cookie", "a=1; b=2"),
        ]
    );
    assert_eq!(result.warnings.len(), 2);
    assert!(
        result
            .warnings
            .iter()
            .all(|warning| !warning.contains("cookies.txt"))
    );
}

#[test]
fn basic_and_bearer_auth() {
    let draft = draft_of("curl -u 'me:p:w' https://x");
    assert_eq!(
        draft.auth,
        Auth::Basic {
            username: "me".into(),
            password: "p:w".into()
        }
    );
    let draft = draft_of("curl --user me https://x");
    assert_eq!(
        draft.auth,
        Auth::Basic {
            username: "me".into(),
            password: String::new()
        }
    );
    let draft = draft_of("curl -H 'Authorization: bearer abc' -H 'X: 1' https://x");
    assert_eq!(
        draft.auth,
        Auth::Bearer {
            token: "abc".into()
        }
    );
    assert_eq!(draft.headers, vec![kv("X", "1")]);
    // Other schemes stay a header.
    let draft = draft_of("curl -H 'Authorization: Token abc' https://x");
    assert_eq!(draft.auth, Auth::None {});
    assert_eq!(draft.headers.len(), 1);
}

// --- import: bodies --------------------------------------------------------

#[test]
fn json_bodies() {
    let draft = draft_of(r#"curl https://x -H 'Content-Type: application/json' -d '{"a":1}'"#);
    assert_eq!(
        draft.body,
        RequestBody::Json {
            text: r#"{"a":1}"#.into()
        }
    );
    let draft = draft_of(r#"curl https://x --data-raw '[1,2]'"#);
    assert_eq!(
        draft.body,
        RequestBody::Json {
            text: "[1,2]".into()
        }
    );
    let draft = draft_of(
        r#"curl https://x -H 'content-type: application/vnd.api+json' --data-binary '{}'"#,
    );
    assert_eq!(draft.body, RequestBody::Json { text: "{}".into() });
}

#[test]
fn form_bodies_join_and_decode() {
    let draft =
        draft_of("curl https://x -d 'a=1&b=x+y' --data 'c=%C3%A7' --data-urlencode 'd=e f&g'");
    assert_eq!(
        draft.body,
        RequestBody::FormUrlEncoded {
            fields: vec![kv("a", "1"), kv("b", "x y"), kv("c", "ç"), kv("d", "e f&g"),]
        }
    );
    assert_eq!(draft.method, HttpMethod::Post);
}

#[test]
fn raw_bodies() {
    let draft = draft_of("curl https://x -H 'Content-Type: text/xml' -d '<a/>'");
    assert_eq!(
        draft.body,
        RequestBody::Raw {
            text: "<a/>".into(),
            content_type: "text/xml".into()
        }
    );
    // Not valid UTF-8 after decoding → raw text.
    let draft = draft_of("curl https://x -d 'a=%FF'");
    assert_eq!(
        draft.body,
        RequestBody::Raw {
            text: "a=%FF".into(),
            content_type: "text/plain".into()
        }
    );
}

#[test]
fn file_data() {
    let draft = draft_of("curl https://x --data-binary @body.bin");
    assert_eq!(
        draft.body,
        RequestBody::Binary {
            file_path: Some("body.bin".into())
        }
    );
    let draft = draft_of("curl https://x --data-raw @literal");
    assert_eq!(
        draft.body,
        RequestBody::FormUrlEncoded {
            fields: vec![kv("@literal", "")]
        }
    );
    let result = imported("curl https://x -d @a.json -d b=1");
    assert_eq!(
        result.draft.body,
        RequestBody::FormUrlEncoded {
            fields: vec![kv("b", "1")]
        }
    );
    assert_eq!(result.warnings.len(), 1);
}

#[test]
fn get_moves_data_into_params() {
    let draft = draft_of("curl -G https://x?a=1 -d b=2 --data-urlencode 'c=d e'");
    assert_eq!(draft.method, HttpMethod::Get);
    assert_eq!(draft.body, RequestBody::None {});
    assert_eq!(
        draft.params,
        vec![kv("a", "1"), kv("b", "2"), kv("c", "d+e")]
    );
}

#[test]
fn multipart_bodies() {
    let result = imported(concat!(
        "curl https://x -F 'name=Ada' -F 'file=@/tmp/a.png;type=image/png' ",
        "--form-string 'raw=@not-a-file' -F 'bad' -d ignored=1"
    ));
    assert_eq!(
        result.draft.body,
        RequestBody::Multipart {
            parts: vec![
                MultipartPart::Text {
                    key: "name".into(),
                    value: "Ada".into(),
                    enabled: true
                },
                MultipartPart::File {
                    key: "file".into(),
                    file_path: "/tmp/a.png".into(),
                    enabled: true
                },
                MultipartPart::Text {
                    key: "raw".into(),
                    value: "@not-a-file".into(),
                    enabled: true
                },
            ]
        }
    );
    assert_eq!(result.draft.method, HttpMethod::Post);
    assert_eq!(result.warnings.len(), 2);
}

// --- import: options and errors --------------------------------------------

#[test]
fn ignored_and_unknown_options() {
    let result = imported(concat!(
        "curl -L -k --compressed -v -i -f -s -S ",
        "-o out.json --max-time 5 -m 7 -w '%{http_code}' -x proxy:1 ",
        "--retry=3 --http2 -Z https://x 'https://second'"
    ));
    assert_eq!(result.draft.url, "https://x");
    assert!(result.draft.params.is_empty());
    assert!(result.warnings.contains(&"Ignored option -o.".to_owned()));
    assert!(
        result
            .warnings
            .contains(&"Ignored option --max-time.".to_owned())
    );
    assert!(
        result
            .warnings
            .contains(&"Ignored option --retry.".to_owned())
    );
    assert!(
        result
            .warnings
            .contains(&"Ignored unsupported option --http2.".to_owned())
    );
    assert!(
        result
            .warnings
            .contains(&"Ignored unsupported option -Z.".to_owned())
    );
    assert!(
        result
            .warnings
            .contains(&"Only the first URL was imported.".to_owned())
    );
    assert!(
        result
            .warnings
            .iter()
            .all(|warning| !warning.contains("out.json"))
    );
    assert_eq!(result.warnings.len(), 9);
}

#[test]
fn errors() {
    assert_eq!(error_code(""), ErrorCode::Parse);
    assert_eq!(error_code("wget https://x"), ErrorCode::Parse);
    assert_eq!(error_code("curl 'https://x"), ErrorCode::Parse);
    assert_eq!(error_code("curl -X TRACE https://x"), ErrorCode::Parse);
    assert_eq!(error_code("curl -H"), ErrorCode::Parse);
    assert_eq!(error_code("curl -s"), ErrorCode::Parse);
    let long = format!("curl https://x -d '{}'", "a".repeat(MAX_COMMAND_BYTES));
    assert_eq!(error_code(&long), ErrorCode::Validation);
    let Err(error) = import("curl -X SECRET-VALUE https://x") else {
        panic!("expected an error");
    };
    assert!(!error.message.contains("SECRET"));
}

// --- export ----------------------------------------------------------------

fn draft(method: HttpMethod, url: &str) -> RequestDraft {
    RequestDraft {
        method,
        url: url.to_owned(),
        ..RequestDraft::default()
    }
}

#[test]
fn quoting() {
    assert_eq!(shell_quote("a b"), "'a b'");
    assert_eq!(shell_quote("it's"), r"'it'\''s'");
    assert_eq!(shell_quote(""), "''");
    let words = shell_words::split(&shell_quote("it's \"x\" $HOME `y`")).unwrap();
    assert_eq!(words, vec!["it's \"x\" $HOME `y`"]);
}

#[test]
fn methods_and_url() {
    assert_eq!(
        export(&draft(HttpMethod::Get, "https://x")),
        "curl 'https://x'"
    );
    assert_eq!(
        export(&draft(HttpMethod::Head, "https://x")),
        "curl --head 'https://x'"
    );
    assert_eq!(
        export(&draft(HttpMethod::Delete, "https://x")),
        "curl -X DELETE 'https://x'"
    );

    let mut with_params = draft(HttpMethod::Get, "{{base}}/items?x=1#frag");
    with_params.params = vec![
        kv("q", "a b&{{term}}"),
        kv("empty", ""),
        KeyValue {
            key: "off".into(),
            value: "1".into(),
            enabled: false,
        },
    ];
    with_params.auth = Auth::ApiKey {
        key: "api key".into(),
        value: "{{key}}".into(),
        location: ApiKeyLocation::Query,
    };
    assert_eq!(
        export(&with_params),
        "curl '{{base}}/items?x=1&q=a%20b%26{{term}}&empty&api%20key={{key}}#frag'"
    );
}

#[test]
fn headers_and_auth() {
    let mut request = draft(HttpMethod::Get, "https://x");
    request.headers = vec![
        kv("Accept", "text/plain"),
        kv("authorization", "manual"),
        KeyValue {
            key: "X-Off".into(),
            value: "1".into(),
            enabled: false,
        },
        kv("", "no key"),
    ];
    request.auth = Auth::Bearer {
        token: "{{token}}".into(),
    };
    assert_eq!(
        export(&request),
        "curl 'https://x' -H 'Accept: text/plain' -H 'Authorization: Bearer {{token}}'"
    );

    request.auth = Auth::Basic {
        username: "me".into(),
        password: "it's".into(),
    };
    assert_eq!(
        export(&request),
        r"curl 'https://x' -H 'Accept: text/plain' -u 'me:it'\''s'"
    );

    request.auth = Auth::ApiKey {
        key: "X-Api-Key".into(),
        value: "k".into(),
        location: ApiKeyLocation::Header,
    };
    request.headers = vec![kv("x-api-key", "old")];
    assert_eq!(export(&request), "curl 'https://x' -H 'X-Api-Key: k'");
}

#[test]
fn bodies() {
    let mut request = draft(HttpMethod::Post, "https://x");
    request.body = RequestBody::Json {
        text: r#"{"a":"it's"}"#.into(),
    };
    assert_eq!(
        export(&request),
        r#"curl -X POST 'https://x' -H 'Content-Type: application/json' --data-raw '{"a":"it'\''s"}'"#
    );
    request.headers = vec![kv("content-type", "application/vnd+json")];
    assert_eq!(
        export(&request),
        r#"curl -X POST 'https://x' -H 'content-type: application/vnd+json' --data-raw '{"a":"it'\''s"}'"#
    );

    request.headers.clear();
    request.body = RequestBody::Raw {
        text: "<a/>".into(),
        content_type: " text/xml ".into(),
    };
    assert_eq!(
        export(&request),
        "curl -X POST 'https://x' -H 'Content-Type: text/xml' --data-raw '<a/>'"
    );

    request.body = RequestBody::FormUrlEncoded {
        fields: vec![
            kv("a b", "c&d"),
            kv("v", "{{x}}"),
            KeyValue {
                key: "off".into(),
                value: "1".into(),
                enabled: false,
            },
        ],
    };
    assert_eq!(
        export(&request),
        "curl -X POST 'https://x' --data-raw 'a+b=c%26d&v={{x}}'"
    );

    request.body = RequestBody::Multipart {
        parts: vec![
            MultipartPart::Text {
                key: "k".into(),
                value: "@v".into(),
                enabled: true,
            },
            MultipartPart::File {
                key: "f".into(),
                file_path: "/tmp/a b.png".into(),
                enabled: true,
            },
            MultipartPart::Text {
                key: "off".into(),
                value: "1".into(),
                enabled: false,
            },
        ],
    };
    assert_eq!(
        export(&request),
        "curl -X POST 'https://x' --form-string 'k=@v' -F 'f=@/tmp/a b.png'"
    );

    request.body = RequestBody::Binary {
        file_path: Some("/tmp/body.bin".into()),
    };
    assert_eq!(
        export(&request),
        "curl -X POST 'https://x' --data-binary '@/tmp/body.bin'"
    );
    request.body = RequestBody::Binary { file_path: None };
    assert_eq!(export(&request), "curl -X POST 'https://x'");
}

// --- round trip -------------------------------------------------------------

#[test]
fn export_then_import_round_trips() {
    let mut json = draft(HttpMethod::Post, "https://api.example.com/users");
    json.headers = vec![
        kv("Content-Type", "application/json"),
        kv("X-Trace", "it's 1"),
    ];
    json.body = RequestBody::Json {
        text: "{\n  \"name\": \"Ada\"\n}".into(),
    };
    json.auth = Auth::Bearer {
        token: "{{token}}".into(),
    };

    let mut form = draft(HttpMethod::Put, "https://x/form");
    form.body = RequestBody::FormUrlEncoded {
        fields: vec![kv("a", "1 2"), kv("b", "ç&=")],
    };
    form.auth = Auth::Basic {
        username: "u".into(),
        password: "p".into(),
    };

    let mut get = draft(HttpMethod::Get, "https://x/search");
    get.params = vec![kv("q", "rust"), kv("page", "2")];
    get.headers = vec![kv("Accept", "application/json")];

    let mut head = draft(HttpMethod::Head, "https://x/health");
    head.body = RequestBody::None {};

    let mut multipart = draft(HttpMethod::Post, "https://x/upload");
    multipart.body = RequestBody::Multipart {
        parts: vec![
            MultipartPart::Text {
                key: "note".into(),
                value: "hi".into(),
                enabled: true,
            },
            MultipartPart::File {
                key: "file".into(),
                file_path: "/tmp/a.png".into(),
                enabled: true,
            },
        ],
    };

    for original in [json, form, get, head, multipart] {
        let command = export(&original);
        let result = imported(&command);
        assert!(result.warnings.is_empty(), "{command}");
        assert_eq!(result.draft, original, "{command}");
    }
}
