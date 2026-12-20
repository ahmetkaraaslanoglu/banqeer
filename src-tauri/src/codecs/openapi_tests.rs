use super::*;
use serde_json::json;

const PETSTORE_YAML: &str = r##"
openapi: 3.0.3
info:
  title: Pet Store
  description: Pets for everyone.
  version: 1.0.0
servers:
  - url: https://{region}.example.com/v1/
    variables:
      region:
        default: eu
tags:
  - name: pets
  - name: store
security:
  - bearerAuth: []
paths:
  /pets:
    parameters:
      - name: X-Trace
        in: header
        schema: { type: string, example: abc }
    get:
      tags: [pets]
      summary: List pets
      description: Lists every pet.
      parameters:
        - name: limit
          in: query
          required: true
          schema: { type: integer, default: 20 }
        - name: status
          in: query
          schema: { type: string, enum: [available, sold] }
        - name: session
          in: cookie
          schema: { type: string }
      responses:
        200:
          description: OK
    post:
      tags: [pets]
      summary: Create pet
      requestBody:
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/Pet'
      responses:
        "201": { description: Created }
  /pets/{petId}:
    get:
      tags: [pets]
      operationId: getPet
      security: []
      parameters:
        - $ref: '#/components/parameters/PetId'
      responses:
        "200": { description: OK }
    delete:
      tags: [pets]
      security:
        - apiKey: []
      responses:
        "204": { description: Gone }
  /store/upload:
    post:
      tags: [store]
      summary: Upload
      security:
        - basic: []
      requestBody:
        content:
          multipart/form-data:
            schema:
              type: object
              properties:
                title: { type: string, example: Report }
                file: { type: string, format: binary }
      callbacks:
        done: {}
      responses:
        "200": { description: OK }
  /store/form:
    put:
      summary: Form
      security:
        - oauth: []
      requestBody:
        content:
          application/x-www-form-urlencoded:
            schema:
              type: object
              properties:
                name: { type: string }
                age: { type: integer }
      responses:
        "200": { description: OK }
    trace:
      responses:
        "200": { description: OK }
components:
  parameters:
    PetId:
      name: petId
      in: path
      required: true
      schema: { type: string, format: uuid }
  schemas:
    Pet:
      type: object
      properties:
        id: { type: integer }
        name: { type: string, example: Rex }
        tag: { type: string, format: email }
        born: { type: string, format: date }
        owner:
          $ref: '#/components/schemas/Owner'
        friends:
          type: array
          items:
            $ref: '#/components/schemas/Pet'
    Owner:
      allOf:
        - type: object
          properties:
            first: { type: string }
        - type: object
          properties:
            vip: { type: boolean }
  securitySchemes:
    bearerAuth: { type: http, scheme: bearer }
    basic: { type: http, scheme: Basic }
    apiKey: { type: apiKey, name: X-Key, in: header }
    oauth: { type: oauth2, flows: {} }
"##;

fn kv(key: &str, value: &str, enabled: bool) -> KeyValue {
    KeyValue {
        key: key.to_owned(),
        value: value.to_owned(),
        enabled,
    }
}

fn petstore() -> OpenApiDecoded {
    decode(PETSTORE_YAML.as_bytes()).unwrap()
}

fn find<'a>(requests: &'a [FileRequest], name: &str) -> &'a RequestDraft {
    &requests
        .iter()
        .find(|request| request.name == name)
        .unwrap_or_else(|| panic!("no request {name}"))
        .request
}

#[test]
fn reads_title_server_and_folders_by_tag() {
    let decoded = petstore();
    assert_eq!(decoded.collection.name, "Pet Store");
    assert_eq!(
        decoded.collection.description.as_deref(),
        Some("Pets for everyone.")
    );
    assert_eq!(decoded.environment_name, "Pet Store");
    assert_eq!(decoded.base_url, "https://eu.example.com/v1");
    let folders: Vec<&str> = decoded
        .collection
        .folders
        .iter()
        .map(|folder| folder.name.as_str())
        .collect();
    assert_eq!(folders, ["pets", "store"]);
    let pets: Vec<&str> = decoded.collection.folders[0]
        .requests
        .iter()
        .map(|request| request.name.as_str())
        .collect();
    // Paths sorted, operations in banqeer's method order; names fall back.
    assert_eq!(
        pets,
        ["List pets", "Create pet", "getPet", "DELETE /pets/{petId}"]
    );
    assert_eq!(decoded.collection.requests[0].name, "Form");
}

#[test]
fn reads_parameters_and_path_templates() {
    let decoded = petstore();
    let pets = &decoded.collection.folders[0].requests;
    let list = find(pets, "List pets");
    assert_eq!(list.method, HttpMethod::Get);
    assert_eq!(list.url, "{{baseUrl}}/pets");
    assert_eq!(
        list.params,
        [kv("limit", "20", true), kv("status", "available", false)]
    );
    assert_eq!(list.headers, [kv("X-Trace", "abc", false)]);
    assert_eq!(
        list.auth,
        Auth::Bearer {
            token: "{{token}}".into()
        }
    );

    let get = find(pets, "getPet");
    assert_eq!(get.url, "{{baseUrl}}/pets/{{petId}}");
    // `security: []` turns the global bearer off.
    assert_eq!(get.auth, Auth::None {});
    assert_eq!(
        find(pets, "DELETE /pets/{petId}").auth,
        Auth::ApiKey {
            key: "X-Key".into(),
            value: "{{apiKey}}".into(),
            location: ApiKeyLocation::Header
        }
    );
}

#[test]
fn builds_bodies_from_schemas_with_refs_and_cycles() {
    let decoded = petstore();
    let create = find(&decoded.collection.folders[0].requests, "Create pet");
    let RequestBody::Json { text } = &create.body else {
        panic!("expected JSON");
    };
    let value: Value = serde_json::from_str(text).unwrap();
    assert_eq!(value["id"], 0);
    assert_eq!(value["name"], "Rex");
    assert_eq!(value["tag"], "user@example.com");
    assert_eq!(value["born"], "2024-01-01");
    assert_eq!(value["owner"], json!({ "first": "string", "vip": true }));
    // The self-reference stops instead of recursing forever.
    assert_eq!(value["friends"], json!([null]));

    let upload = find(&decoded.collection.folders[1].requests, "Upload");
    assert_eq!(
        upload.body,
        RequestBody::Multipart {
            parts: vec![
                MultipartPart::File {
                    key: "file".into(),
                    file_path: String::new(),
                    enabled: true
                },
                MultipartPart::Text {
                    key: "title".into(),
                    value: "Report".into(),
                    enabled: true
                },
            ]
        }
    );
    assert_eq!(
        upload.auth,
        Auth::Basic {
            username: "{{username}}".into(),
            password: "{{password}}".into()
        }
    );

    let form = find(&decoded.collection.requests, "Form");
    assert_eq!(
        form.body,
        RequestBody::FormUrlEncoded {
            fields: vec![kv("age", "0", true), kv("name", "string", true)]
        }
    );
    assert_eq!(form.auth, Auth::None {});
}

#[test]
fn counts_what_was_skipped() {
    assert_eq!(
        petstore().warnings,
        [
            "1 callback",
            "1 cookie parameter",
            "1 TRACE operation",
            "1 request with unsupported auth (oauth2)",
        ]
    );
}

#[test]
fn reads_openapi_3_1_json_with_examples() {
    let document = json!({
        "openapi": "3.1.0",
        "info": { "title": "  " },
        "webhooks": { "ping": {} },
        "paths": {
            "/echo": {
                "post": {
                    "requestBody": { "content": {
                        "text/plain": { "example": "hello" },
                        "application/vnd.api+json": {
                            "examples": { "first": { "value": { "a": 1 } } },
                            "schema": { "type": ["object", "null"] }
                        }
                    }},
                    "parameters": [{
                        "name": "q", "in": "query",
                        "examples": { "x": { "value": "cats" } }
                    }],
                    "security": [{ "key": [] }]
                }
            },
            "/raw": {
                "put": { "requestBody": { "content": { "text/csv": { "example": "a,b" } } } }
            },
            "/bin": {
                "put": { "requestBody": { "content": { "application/octet-stream": {} } } }
            },
            "/ext": { "$ref": "other.yaml#/paths/x" }
        },
        "components": { "securitySchemes": {
            "key": { "type": "apiKey", "name": "token", "in": "query" }
        }}
    });
    let decoded = decode(&serde_json::to_vec(&document).unwrap()).unwrap();
    assert_eq!(decoded.collection.name, "Imported API");
    assert_eq!(decoded.base_url, "");
    let echo = find(&decoded.collection.requests, "POST /echo");
    assert_eq!(echo.params, [kv("q", "cats", false)]);
    assert_eq!(
        echo.body,
        RequestBody::Json {
            text: "{\n  \"a\": 1\n}".into()
        }
    );
    assert_eq!(
        echo.auth,
        Auth::ApiKey {
            key: "token".into(),
            value: "{{apiKey}}".into(),
            location: ApiKeyLocation::Query
        }
    );
    assert_eq!(
        find(&decoded.collection.requests, "PUT /raw").body,
        RequestBody::Raw {
            text: "a,b".into(),
            content_type: "text/csv".into()
        }
    );
    assert_eq!(
        find(&decoded.collection.requests, "PUT /bin").body,
        RequestBody::Binary { file_path: None }
    );
    assert_eq!(
        decoded.warnings,
        [
            "no server URL (set baseUrl in the environment)",
            "1 webhook",
            "1 external reference",
        ]
    );
}

#[test]
fn refuses_swagger_2_and_other_files() {
    let swagger = decode(b"swagger: '2.0'\ninfo: { title: Old }\npaths: {}\n").unwrap_err();
    assert_eq!(swagger.code, ErrorCode::Parse);
    assert!(swagger.message.contains("Swagger 2.0"));
    for bytes in [
        &b"{\"format\":\"banqeer.collection\"}"[..],
        b"openapi: 2.5\n",
        b"just text: [",
        b"- 1\n- 2\n",
    ] {
        assert_eq!(decode(bytes).unwrap_err().code, ErrorCode::Parse);
    }
}

fn collection() -> FileCollection {
    FileCollection {
        name: "Shop".into(),
        description: Some("Shop API".into()),
        requests: vec![FileRequest {
            name: "Health".into(),
            request: RequestDraft {
                url: "https://status.example.com/health".into(),
                ..RequestDraft::default()
            },
            examples: Vec::new(),
        }],
        folders: vec![FileFolder {
            name: "Items".into(),
            requests: vec![
                FileRequest {
                    name: "Get item".into(),
                    request: RequestDraft {
                        url: "{{baseUrl}}/items/{{id}}".into(),
                        params: vec![kv("expand", "all", true)],
                        headers: vec![
                            kv("Accept", "application/json", true),
                            kv("Authorization", "Bearer secret", true),
                            kv("Content-Type", "application/json", true),
                        ],
                        auth: Auth::Bearer {
                            token: "super-secret-token".into(),
                        },
                        ..RequestDraft::default()
                    },
                    examples: Vec::new(),
                },
                FileRequest {
                    name: "Same again".into(),
                    request: RequestDraft {
                        url: "{{baseUrl}}/items/:id".into(),
                        ..RequestDraft::default()
                    },
                    examples: Vec::new(),
                },
                FileRequest {
                    name: "Create item".into(),
                    request: RequestDraft {
                        method: HttpMethod::Post,
                        url: "{{baseUrl}}/items".into(),
                        body: RequestBody::Json {
                            text: "{\"name\":\"Lamp\"}".into(),
                        },
                        auth: Auth::ApiKey {
                            key: "X-Key".into(),
                            value: "key-secret".into(),
                            location: ApiKeyLocation::Header,
                        },
                        ..RequestDraft::default()
                    },
                    examples: Vec::new(),
                },
            ],
            folders: vec![FileFolder {
                name: "Files".into(),
                description: None,
                folders: vec![],
                requests: vec![FileRequest {
                    name: "Upload".into(),
                    request: RequestDraft {
                        method: HttpMethod::Put,
                        url: "{{baseUrl}}/items/{{id}}/file".into(),
                        body: RequestBody::Multipart {
                            parts: vec![
                                MultipartPart::Text {
                                    key: "title".into(),
                                    value: "Doc".into(),
                                    enabled: true,
                                },
                                MultipartPart::File {
                                    key: "file".into(),
                                    file_path: "/tmp/secret.pdf".into(),
                                    enabled: true,
                                },
                            ],
                        },
                        auth: Auth::Basic {
                            username: "admin".into(),
                            password: "hunter2".into(),
                        },
                        ..RequestDraft::default()
                    },
                    examples: Vec::new(),
                }],
            }],
            description: None,
        }],
    }
}

fn values() -> HashMap<String, String> {
    HashMap::from([("baseUrl".to_owned(), "https://api.shop.com".to_owned())])
}

#[test]
fn exports_paths_servers_tags_and_security() {
    let encoded = encode(&collection(), ExportFormat::Json, &values()).unwrap();
    let text = String::from_utf8(encoded.bytes.clone()).unwrap();
    for secret in [
        "super-secret-token",
        "key-secret",
        "hunter2",
        "Bearer secret",
    ] {
        assert!(!text.contains(secret), "{secret} leaked");
    }
    let document: Value = serde_json::from_slice(&encoded.bytes).unwrap();
    assert_eq!(document["openapi"], "3.0.3");
    assert_eq!(document["info"]["title"], "Shop");
    assert_eq!(
        document["servers"],
        json!([
            { "url": "https://status.example.com" },
            { "url": "{baseUrl}", "variables": { "baseUrl": { "default": "https://api.shop.com" } } }
        ])
    );
    assert_eq!(
        document["tags"],
        json!([{ "name": "Items" }, { "name": "Items / Files" }])
    );

    let get = &document["paths"]["/items/{id}"]["get"];
    assert_eq!(get["summary"], "Get item");
    assert_eq!(get["tags"], json!(["Items"]));
    let names: Vec<&str> = get["parameters"]
        .as_array()
        .unwrap()
        .iter()
        .map(|parameter| parameter["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["id", "expand", "Accept"]);
    assert_eq!(get["parameters"][0]["in"], "path");
    assert_eq!(get["parameters"][0]["required"], true);
    assert_eq!(get["security"], json!([{ "bearerAuth": [] }]));
    assert_eq!(get["responses"]["default"]["description"], "Response");

    let create = &document["paths"]["/items"]["post"];
    assert_eq!(
        create["requestBody"]["content"]["application/json"]["example"],
        json!({ "name": "Lamp" })
    );
    assert_eq!(create["security"], json!([{ "apiKey_header_X-Key": [] }]));
    let upload = &document["paths"]["/items/{id}/file"]["put"];
    assert_eq!(upload["tags"], json!(["Items / Files"]));
    assert_eq!(
        upload["requestBody"]["content"]["multipart/form-data"]["schema"]["properties"]["file"],
        json!({ "type": "string", "format": "binary" })
    );
    assert_eq!(
        document["components"]["securitySchemes"],
        json!({
            "apiKey_header_X-Key": { "type": "apiKey", "name": "X-Key", "in": "header" },
            "basicAuth": { "type": "http", "scheme": "basic" },
            "bearerAuth": { "type": "http", "scheme": "bearer" }
        })
    );
    assert_eq!(
        encoded.warnings,
        ["1 request with the same method and path (kept the first)"]
    );
}

#[test]
fn exports_readable_yaml_that_imports_back() {
    let encoded = encode(&collection(), ExportFormat::Yaml, &values()).unwrap();
    let text = String::from_utf8(encoded.bytes.clone()).unwrap();
    assert!(text.starts_with("openapi: 3.0.3\ninfo:\n  title: Shop\n"));
    let decoded = decode(&encoded.bytes).unwrap();
    assert_eq!(decoded.base_url, "https://status.example.com");
    let items = &decoded.collection.folders[0];
    assert_eq!(items.name, "Items");
    let create = find(&items.requests, "Create item");
    assert_eq!(create.method, HttpMethod::Post);
    assert_eq!(create.url, "{{baseUrl}}/items");
    assert_eq!(
        create.body,
        RequestBody::Json {
            text: "{\n  \"name\": \"Lamp\"\n}".into()
        }
    );
    assert_eq!(
        find(&decoded.collection.folders[1].requests, "Upload").url,
        "{{baseUrl}}/items/{{id}}/file"
    );
}

#[test]
fn picks_the_format_from_the_file_name() {
    assert_eq!(ExportFormat::for_file_name("api.JSON"), ExportFormat::Json);
    assert_eq!(ExportFormat::for_file_name("api.yaml"), ExportFormat::Yaml);
    assert_eq!(ExportFormat::for_file_name("api"), ExportFormat::Yaml);
}

#[test]
fn lists_server_variables() {
    assert_eq!(
        server_variables(&collection())
            .into_iter()
            .collect::<Vec<_>>(),
        ["baseUrl"]
    );
}

#[test]
fn reads_descriptions_and_response_examples() {
    let decoded = petstore();
    let list = find(&decoded.collection.folders[0].requests, "List pets");
    assert_eq!(list.description.as_deref(), Some("Lists every pet."));

    let document = json!({
        "openapi": "3.0.3",
        "info": { "title": "Docs" },
        "tags": [{ "name": "users", "description": "  User endpoints " }],
        "paths": { "/users/{id}": { "get": {
            "tags": ["users"],
            "summary": "Get user",
            "responses": {
                "200": {
                    "description": "OK",
                    "content": { "application/json": { "example": { "id": 1 } } }
                },
                "404": {
                    "description": "Not found",
                    "content": { "application/json": { "examples": {
                        "missing": { "value": { "error": "missing" } },
                        "gone": { "$ref": "#/components/examples/Gone" }
                    } } }
                },
                "default": {
                    "description": "Error",
                    "content": { "application/json": { "example": {} } }
                }
            }
        } } },
        "components": { "examples": { "Gone": { "value": "gone" } } }
    });
    let decoded = decode(&serde_json::to_vec(&document).unwrap()).unwrap();
    let users = &decoded.collection.folders[0];
    assert_eq!(users.description.as_deref(), Some("User endpoints"));
    let examples = &users.requests[0].examples;
    let summary: Vec<(u16, &str, &str)> = examples
        .iter()
        .map(|example| {
            (
                example.status_code,
                example.name.as_str(),
                example.body.as_str(),
            )
        })
        .collect();
    assert_eq!(
        summary,
        [
            (200, "OK", "{\n  \"id\": 1\n}"),
            (404, "gone", "gone"),
            (404, "missing", "{\n  \"error\": \"missing\"\n}"),
        ]
    );
    assert_eq!(
        examples[0].content_type.as_deref(),
        Some("application/json")
    );
    assert_eq!(examples[1].status_text.as_deref(), Some("Not found"));
}

#[test]
fn exports_descriptions_and_examples_that_import_back() {
    let mut shop = collection();
    shop.folders[0].description = Some("Item endpoints".into());
    let create = &mut shop.folders[0].requests[2];
    create.request.description = Some("Creates an item.".into());
    create.examples = vec![
        FileExample {
            name: "Created".into(),
            status_code: 201,
            status_text: Some("Created".into()),
            headers: vec![],
            content_type: Some("application/json; charset=utf-8".into()),
            body: "{\"id\":7}".into(),
        },
        FileExample {
            name: "Invalid".into(),
            status_code: 422,
            status_text: None,
            headers: vec![],
            content_type: Some("application/json".into()),
            body: "{\"error\":\"name\"}".into(),
        },
        FileExample {
            name: "Also invalid".into(),
            status_code: 422,
            status_text: None,
            headers: vec![],
            content_type: Some("application/json".into()),
            body: "not json".into(),
        },
    ];
    let encoded = encode(&shop, ExportFormat::Json, &values()).unwrap();
    let document: Value = serde_json::from_slice(&encoded.bytes).unwrap();
    assert_eq!(
        document["tags"][0],
        json!({ "name": "Items", "description": "Item endpoints" })
    );
    let post = &document["paths"]["/items"]["post"];
    assert_eq!(post["description"], "Creates an item.");
    assert_eq!(
        post["responses"]["201"],
        json!({
            "description": "Created",
            "content": { "application/json": { "example": { "id": 7 } } }
        })
    );
    let invalid = &post["responses"]["422"]["content"]["application/json"]["examples"];
    assert_eq!(invalid["Invalid"]["value"], json!({ "error": "name" }));
    assert_eq!(invalid["Also invalid"]["value"], "not json");
    // Requests without examples keep the placeholder response.
    assert_eq!(
        document["paths"]["/items/{id}"]["get"]["responses"],
        json!({ "default": { "description": "Response" } })
    );

    let decoded = decode(&encoded.bytes).unwrap();
    let items = &decoded.collection.folders[0];
    assert_eq!(items.description.as_deref(), Some("Item endpoints"));
    let create = find_request(&items.requests, "Create item");
    assert_eq!(
        create.request.description.as_deref(),
        Some("Creates an item.")
    );
    let names: Vec<&str> = create
        .examples
        .iter()
        .map(|example| example.name.as_str())
        .collect();
    assert_eq!(names, ["Created", "Also invalid", "Invalid"]);
}

fn find_request<'a>(requests: &'a [FileRequest], name: &str) -> &'a FileRequest {
    requests
        .iter()
        .find(|request| request.name == name)
        .unwrap_or_else(|| panic!("no request {name}"))
}
