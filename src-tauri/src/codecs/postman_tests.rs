use super::*;
use serde_json::json;

fn decode_value(value: &Value) -> Result<PostmanDecoded, AppError> {
    decode(&serde_json::to_vec(value).unwrap())
}

fn kv(key: &str, value: &str, enabled: bool) -> KeyValue {
    KeyValue {
        key: key.to_owned(),
        value: value.to_owned(),
        enabled,
    }
}

fn sample() -> Value {
    json!({
        "info": {
            "_postman_id": "abc",
            "name": "  Store API ",
            "description": { "content": "The store." },
            "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
        },
        "auth": { "type": "bearer", "bearer": [{ "key": "token", "value": "{{token}}", "type": "string" }] },
        "event": [{ "listen": "prerequest", "script": { "exec": ["console.log(1)"] } }],
        "variable": [{ "key": "baseUrl", "value": "https://api.example.com" }],
        "item": [
            {
                "name": "Users",
                "description": "User endpoints",
                "item": [
                    {
                        "name": "List users",
                        "request": {
                            "method": "GET",
                            "header": [
                                { "key": "Accept", "value": "application/json" },
                                { "key": "X-Debug", "value": "1", "disabled": true }
                            ],
                            "url": {
                                "raw": "{{baseUrl}}/users?page=1",
                                "host": ["{{baseUrl}}"],
                                "path": ["users"],
                                "query": [
                                    { "key": "page", "value": "1" },
                                    { "key": "limit", "value": "10", "disabled": true }
                                ]
                            }
                        },
                        "response": [{ "name": "OK" }, { "name": "Empty" }]
                    },
                    {
                        "name": "Create user",
                        "event": [{ "listen": "test", "script": { "exec": ["pm.test()"] } }],
                        "request": {
                            "method": "post",
                            "auth": { "type": "basic", "basic": [
                                { "key": "username", "value": "ada" },
                                { "key": "password", "value": "{{password}}" }
                            ]},
                            "body": { "mode": "raw", "raw": "{\"name\":\"Ada\"}", "options": { "raw": { "language": "json" } } },
                            "url": "{{baseUrl}}/users"
                        }
                    }
                ]
            },
            {
                "name": "Public",
                "auth": { "type": "noauth" },
                "item": [
                    {
                        "name": "Form",
                        "request": {
                            "method": "PUT",
                            "body": { "mode": "urlencoded", "urlencoded": [
                                { "key": "a", "value": "1" },
                                { "key": "b", "value": "2", "disabled": true }
                            ]},
                            "url": { "raw": "https://example.com/form" }
                        }
                    },
                    {
                        "name": "Upload",
                        "request": {
                            "method": "POST",
                            "body": { "mode": "formdata", "formdata": [
                                { "key": "title", "value": "Report", "type": "text" },
                                { "key": "file", "src": ["/tmp/a.pdf"], "type": "file", "disabled": true }
                            ]},
                            "url": "https://example.com/upload"
                        }
                    },
                    {
                        "name": "Binary",
                        "request": {
                            "method": "PATCH",
                            "body": { "mode": "file", "file": { "src": "/tmp/img.png" } },
                            "url": "https://example.com/img"
                        }
                    },
                    {
                        "name": "Xml",
                        "request": {
                            "method": "POST",
                            "body": { "mode": "raw", "raw": "<a/>", "options": { "raw": { "language": "xml" } } },
                            "url": "https://example.com/xml"
                        }
                    }
                ]
            },
            {
                "name": "Key in query",
                "request": {
                    "method": "DELETE",
                    "auth": { "type": "apikey", "apikey": [
                        { "key": "key", "value": "api_key" },
                        { "key": "value", "value": "{{apiKey}}" },
                        { "key": "in", "value": "query" }
                    ]},
                    "url": "https://example.com/items/:id"
                }
            },
            {
                "name": "OAuth",
                "request": {
                    "method": "GET",
                    "auth": { "type": "oauth2", "oauth2": [] },
                    "body": { "mode": "graphql", "graphql": { "query": "{ x }" } },
                    "url": "https://example.com/graphql"
                }
            },
            {
                "name": "Odd method",
                "request": { "method": "COPY", "url": "https://example.com/copy" }
            }
        ]
    })
}

#[test]
fn reads_folders_requests_and_names() {
    let decoded = decode_value(&sample()).unwrap();
    let collection = &decoded.collection;
    assert_eq!(collection.name, "Store API");
    assert_eq!(collection.description.as_deref(), Some("The store."));
    let folder_names: Vec<&str> = collection
        .folders
        .iter()
        .map(|folder| folder.name.as_str())
        .collect();
    assert_eq!(folder_names, ["Users", "Public"]);
    let root_names: Vec<&str> = collection
        .requests
        .iter()
        .map(|request| request.name.as_str())
        .collect();
    assert_eq!(root_names, ["Key in query", "OAuth", "Odd method"]);
}

#[test]
fn reads_url_params_headers_and_inherited_auth() {
    let decoded = decode_value(&sample()).unwrap();
    let users = &decoded.collection.folders[0];
    let list = &users.requests[0].request;
    assert_eq!(list.method, HttpMethod::Get);
    assert_eq!(list.url, "{{baseUrl}}/users");
    assert_eq!(
        list.params,
        [kv("page", "1", true), kv("limit", "10", false)]
    );
    assert_eq!(
        list.headers,
        [
            kv("Accept", "application/json", true),
            kv("X-Debug", "1", false)
        ]
    );
    // Inherited from the collection.
    assert_eq!(
        list.auth,
        Auth::Bearer {
            token: "{{token}}".into()
        }
    );

    let create = &users.requests[1].request;
    assert_eq!(create.method, HttpMethod::Post);
    assert_eq!(
        create.auth,
        Auth::Basic {
            username: "ada".into(),
            password: "{{password}}".into()
        }
    );
    assert_eq!(
        create.body,
        RequestBody::Json {
            text: "{\"name\":\"Ada\"}".into()
        }
    );
}

#[test]
fn reads_every_body_mode() {
    let decoded = decode_value(&sample()).unwrap();
    let public = &decoded.collection.folders[1];
    let bodies: Vec<&RequestBody> = public
        .requests
        .iter()
        .map(|request| &request.request.body)
        .collect();
    assert_eq!(
        bodies[0],
        &RequestBody::FormUrlEncoded {
            fields: vec![kv("a", "1", true), kv("b", "2", false)]
        }
    );
    assert_eq!(
        bodies[1],
        &RequestBody::Multipart {
            parts: vec![
                MultipartPart::Text {
                    key: "title".into(),
                    value: "Report".into(),
                    enabled: true
                },
                MultipartPart::File {
                    key: "file".into(),
                    file_path: "/tmp/a.pdf".into(),
                    enabled: false
                },
            ]
        }
    );
    assert_eq!(
        bodies[2],
        &RequestBody::Binary {
            file_path: Some("/tmp/img.png".into())
        }
    );
    assert_eq!(
        bodies[3],
        &RequestBody::Raw {
            text: "<a/>".into(),
            content_type: "application/xml".into()
        }
    );
    // A folder with `noauth` stops the collection's bearer token.
    assert!(
        public
            .requests
            .iter()
            .all(|request| request.request.auth == Auth::None {})
    );
}

#[test]
fn reads_api_key_and_keeps_path_variables() {
    let decoded = decode_value(&sample()).unwrap();
    let request = &decoded.collection.requests[0].request;
    assert_eq!(request.method, HttpMethod::Delete);
    assert_eq!(request.url, "https://example.com/items/:id");
    assert_eq!(
        request.auth,
        Auth::ApiKey {
            key: "api_key".into(),
            value: "{{apiKey}}".into(),
            location: ApiKeyLocation::Query
        }
    );
}

#[test]
fn counts_what_was_skipped() {
    let decoded = decode_value(&sample()).unwrap();
    assert_eq!(
        decoded.warnings,
        [
            "2 scripts",
            "1 collection variable",
            "1 GraphQL body",
            "1 request with an unsupported method (sent as GET)",
            "1 request with unsupported auth (oauth2)",
        ]
    );
    let oauth = &decoded.collection.requests[1].request;
    assert_eq!(oauth.auth, Auth::None {});
    assert_eq!(oauth.body, RequestBody::None {});
    assert_eq!(
        decoded.collection.requests[2].request.method,
        HttpMethod::Get
    );
}

#[test]
fn reads_v2_0_auth_objects_and_url_parts() {
    let decoded = decode_value(&json!({
        "info": {
            "name": "Old",
            "schema": "https://schema.getpostman.com/json/collection/v2.0.0/collection.json"
        },
        "item": [{
            "name": "Parts",
            "request": {
                "method": "GET",
                "auth": { "type": "basic", "basic": { "username": "u", "password": "p" } },
                "header": "Accept: text/plain\nX-A: b",
                "url": { "protocol": "https", "host": ["api", "example", "com"], "port": "8443", "path": ["v1", "items"] }
            }
        }, {
            "name": "Only a URL",
            "request": "https://example.com/a?x=1&y#top"
        }]
    }))
    .unwrap();
    let parts = &decoded.collection.requests[0].request;
    assert_eq!(parts.url, "https://api.example.com:8443/v1/items");
    assert_eq!(
        parts.auth,
        Auth::Basic {
            username: "u".into(),
            password: "p".into()
        }
    );
    assert_eq!(
        parts.headers,
        [kv("Accept", "text/plain", true), kv("X-A", "b", true)]
    );
    let plain = &decoded.collection.requests[1].request;
    assert_eq!(plain.url, "https://example.com/a");
    assert_eq!(plain.params, [kv("x", "1", true), kv("y", "", true)]);
    assert!(decoded.warnings.is_empty());
}

#[test]
fn rejects_files_that_are_not_postman_collections() {
    for value in [
        json!({ "format": "banqeer.collection", "version": 1 }),
        json!({ "info": { "name": "x" } }),
        json!({ "info": { "name": "x", "schema": "https://schema.getpostman.com/json/collection/v1.0.0/collection.json" }, "item": [] }),
        json!([1, 2]),
    ] {
        let error = decode_value(&value).unwrap_err();
        assert_eq!(error.code, ErrorCode::Parse);
    }
    assert_eq!(decode(b"not json").unwrap_err().code, ErrorCode::Parse);
}

#[test]
fn missing_names_fall_back() {
    let decoded = decode_value(&json!({
        "info": { "name": " " },
        "item": [{ "item": [] }, { "request": { "url": "https://x" } }]
    }))
    .unwrap();
    assert_eq!(decoded.collection.name, "Imported collection");
    assert_eq!(decoded.collection.folders[0].name, "Folder");
    assert_eq!(decoded.collection.requests[0].name, "Request");
}

#[test]
fn refuses_folders_nested_too_deeply() {
    let mut item = json!({ "name": "leaf", "item": [] });
    for _ in 0..MAX_FOLDER_DEPTH {
        item = json!({ "name": "f", "item": [item] });
    }
    let error = decode_value(&json!({ "info": { "name": "Deep" }, "item": [item] })).unwrap_err();
    assert_eq!(error.code, ErrorCode::Parse);
}

fn banqeer_collection() -> FileCollection {
    FileCollection {
        name: "Round trip".into(),
        description: Some("Kept.".into()),
        folders: vec![FileFolder {
            name: "Folder".into(),
            folders: vec![FileFolder {
                name: "Inner".into(),
                description: None,
                folders: vec![],
                requests: vec![FileRequest {
                    name: "Upload".into(),
                    request: RequestDraft {
                        method: HttpMethod::Post,
                        url: "{{base}}/upload".into(),
                        body: RequestBody::Multipart {
                            parts: vec![
                                MultipartPart::Text {
                                    key: "t".into(),
                                    value: "v".into(),
                                    enabled: true,
                                },
                                MultipartPart::File {
                                    key: "f".into(),
                                    file_path: "/tmp/f".into(),
                                    enabled: false,
                                },
                            ],
                        },
                        ..RequestDraft::default()
                    },
                    examples: Vec::new(),
                }],
            }],
            requests: vec![FileRequest {
                name: "Form".into(),
                request: RequestDraft {
                    method: HttpMethod::Put,
                    url: "https://example.com/form".into(),
                    body: RequestBody::FormUrlEncoded {
                        fields: vec![kv("a", "1", true), kv("b", "", false)],
                    },
                    auth: Auth::ApiKey {
                        key: "X-Key".into(),
                        value: "{{key}}".into(),
                        location: ApiKeyLocation::Header,
                    },
                    ..RequestDraft::default()
                },
                examples: Vec::new(),
            }],
            description: None,
        }],
        requests: vec![
            FileRequest {
                name: "List".into(),
                request: RequestDraft {
                    method: HttpMethod::Get,
                    url: "{{base}}/items".into(),
                    params: vec![kv("page", "2", true), kv("debug", "true", false)],
                    headers: vec![kv("Accept", "application/json", true)],
                    auth: Auth::Bearer {
                        token: "{{token}}".into(),
                    },
                    ..RequestDraft::default()
                },
                examples: Vec::new(),
            },
            FileRequest {
                name: "Create".into(),
                request: RequestDraft {
                    method: HttpMethod::Post,
                    url: "{{base}}/items".into(),
                    body: RequestBody::Json {
                        text: "{\n  \"a\": 1\n}".into(),
                    },
                    auth: Auth::Basic {
                        username: "u".into(),
                        password: "p".into(),
                    },
                    ..RequestDraft::default()
                },
                examples: Vec::new(),
            },
            FileRequest {
                name: "Text".into(),
                request: RequestDraft {
                    method: HttpMethod::Patch,
                    url: "{{base}}/text".into(),
                    body: RequestBody::Raw {
                        text: "hello".into(),
                        content_type: "text/plain".into(),
                    },
                    ..RequestDraft::default()
                },
                examples: Vec::new(),
            },
            FileRequest {
                name: "Binary".into(),
                request: RequestDraft {
                    method: HttpMethod::Put,
                    url: "{{base}}/bin".into(),
                    body: RequestBody::Binary {
                        file_path: Some("/tmp/b".into()),
                    },
                    ..RequestDraft::default()
                },
                examples: Vec::new(),
            },
        ],
    }
}

#[test]
fn export_round_trips_through_import() {
    let collection = banqeer_collection();
    let bytes = encode(&collection).unwrap();
    assert!(bytes.ends_with(b"}\n"));
    let decoded = decode(&bytes).unwrap();
    assert_eq!(decoded.collection, collection);
    assert!(decoded.warnings.is_empty());
}

#[test]
fn export_writes_postman_v2_1_shapes() {
    let bytes = encode(&banqeer_collection()).unwrap();
    let value: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(value["info"]["schema"], SCHEMA_V2_1);
    assert_eq!(value["info"]["description"], "Kept.");
    // Folders first, then requests.
    assert_eq!(value["item"][0]["name"], "Folder");
    let list = &value["item"][1]["request"];
    assert_eq!(list["url"]["raw"], "{{base}}/items?page=2");
    assert_eq!(list["url"]["query"][1]["disabled"], true);
    assert_eq!(list["auth"]["type"], "bearer");
    assert_eq!(list["auth"]["bearer"][0]["key"], "token");
    let text = &value["item"][3]["request"];
    assert_eq!(text["auth"]["type"], "noauth");
    assert_eq!(text["body"]["options"]["raw"]["language"], "text");
    // A binary body with no file is left out.
    let mut no_file = banqeer_collection();
    no_file.requests[3].request.body = RequestBody::Binary { file_path: None };
    let value: Value = serde_json::from_slice(&encode(&no_file).unwrap()).unwrap();
    assert!(value["item"][4]["request"].get("body").is_none());
}

#[test]
fn export_adds_a_content_type_header_for_unmapped_raw_types() {
    let mut collection = banqeer_collection();
    collection.requests[2].request.body = RequestBody::Raw {
        text: "a,b".into(),
        content_type: "text/csv".into(),
    };
    let value: Value = serde_json::from_slice(&encode(&collection).unwrap()).unwrap();
    let request = &value["item"][3]["request"];
    assert_eq!(request["header"][0]["key"], "Content-Type");
    assert_eq!(request["header"][0]["value"], "text/csv");
}

#[test]
fn reads_descriptions_and_saved_responses() {
    let decoded = decode_value(&sample()).unwrap();
    let users = &decoded.collection.folders[0];
    assert_eq!(users.description.as_deref(), Some("User endpoints"));
    let names: Vec<&str> = users.requests[0]
        .examples
        .iter()
        .map(|example| example.name.as_str())
        .collect();
    assert_eq!(names, ["OK", "Empty"]);

    let with_response = decode_value(&json!({
        "info": { "name": "R" },
        "item": [{
            "name": "Get",
            "request": { "method": "GET", "url": "https://x", "description": { "content": "Gets x." } },
            "response": [{
                "name": "Not found",
                "status": "Not Found",
                "code": 404,
                "header": [{ "key": "Content-Type", "value": "application/json" }],
                "body": "{\"error\":true}"
            }]
        }]
    }))
    .unwrap();
    let request = &with_response.collection.requests[0];
    assert_eq!(request.request.description.as_deref(), Some("Gets x."));
    let example = &request.examples[0];
    assert_eq!(example.status_code, 404);
    assert_eq!(example.status_text.as_deref(), Some("Not Found"));
    assert_eq!(example.content_type.as_deref(), Some("application/json"));
    assert_eq!(example.body, "{\"error\":true}");
}

#[test]
fn export_round_trips_descriptions_and_examples() {
    let mut collection = banqeer_collection();
    collection.folders[0].description = Some("Folder docs".into());
    collection.requests[0].request.description = Some("Lists items.".into());
    collection.requests[0].examples = vec![FileExample {
        name: "200 OK".into(),
        status_code: 200,
        status_text: Some("OK".into()),
        headers: vec![ResponseHeader {
            key: "Content-Type".into(),
            value: "application/json".into(),
        }],
        content_type: Some("application/json".into()),
        body: "[]".into(),
    }];
    let bytes = encode(&collection).unwrap();
    let value: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(value["item"][0]["description"], "Folder docs");
    assert_eq!(value["item"][1]["request"]["description"], "Lists items.");
    assert_eq!(value["item"][1]["response"][0]["code"], 200);
    assert_eq!(
        value["item"][1]["response"][0]["_postman_previewlanguage"],
        "json"
    );
    let decoded = decode(&bytes).unwrap();
    assert_eq!(decoded.collection, collection);
    assert!(decoded.warnings.is_empty());
}
