use serde_json::{Value, json};

use super::*;
use crate::error::ErrorCode;
use crate::models::request::{Auth, HttpMethod, RequestBody};

const EXAMPLE: &str = include_str!("../../../fixtures/collections/example.banqeer.json");

fn draft(url: &str) -> RequestDraft {
    RequestDraft {
        method: HttpMethod::Get,
        url: url.to_owned(),
        params: vec![],
        headers: vec![],
        body: RequestBody::None {},
        auth: Auth::None {},
        description: None,
    }
}

fn request(name: &str) -> FileRequest {
    FileRequest {
        name: name.to_owned(),
        request: draft("https://example.com"),
    }
}

fn file_value() -> Value {
    serde_json::from_str(EXAMPLE).unwrap()
}

fn decode_value(value: &Value) -> Result<FileCollection, AppError> {
    decode(&serde_json::to_vec(value).unwrap())
}

fn assert_parse(result: Result<FileCollection, AppError>, message: &str) {
    let error = result.unwrap_err();
    assert_eq!(error.code, ErrorCode::Parse);
    assert_eq!(error.message, message);
}

/// A folder chain `depth` levels deep with one request at the bottom.
fn nested(depth: usize) -> Vec<FileFolder> {
    let mut folders = vec![];
    let mut requests = vec![request("Deep")];
    for level in (1..=depth).rev() {
        folders = vec![FileFolder {
            name: format!("Level {level}"),
            folders,
            requests,
        }];
        requests = vec![];
    }
    folders
}

fn collection(folders: Vec<FileFolder>) -> FileCollection {
    FileCollection {
        name: "C".into(),
        description: None,
        folders,
        requests: vec![request("Root")],
    }
}

#[test]
fn encode_writes_header_in_order_pretty_with_newline() {
    let bytes = encode(&CollectionFile::new(collection(vec![]))).unwrap();
    let text = String::from_utf8(bytes).unwrap();
    assert!(text.starts_with("{\n  \"format\": \"banqeer.collection\",\n  \"version\": 1,\n"));
    assert!(text.ends_with("}\n"));
    let value: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(value["collection"]["description"], Value::Null);
    assert_eq!(value["collection"]["requests"][0]["name"], "Root");
    assert_eq!(
        value["collection"]["requests"][0]["request"]["method"],
        "GET"
    );
}

#[test]
fn decodes_the_example_file_and_round_trips() {
    let collection = decode(EXAMPLE.as_bytes()).unwrap();
    assert_eq!(collection.name, "Example API");
    assert_eq!(collection.folders[0].folders[0].name, "Admin");
    assert_eq!(collection.requests.len(), 5);
    let encoded = encode(&CollectionFile::new(collection)).unwrap();
    let again: Value = serde_json::from_slice(&encoded).unwrap();
    assert_eq!(again, file_value());
}

#[test]
fn names_are_trimmed_and_blank_descriptions_dropped() {
    let mut value = file_value();
    value["collection"]["name"] = json!("  Example  ");
    value["collection"]["description"] = json!("   ");
    value["collection"]["folders"][0]["name"] = json!(" Users ");
    value["collection"]["requests"][0]["name"] = json!("\tHealth\n");
    let collection = decode_value(&value).unwrap();
    assert_eq!(collection.name, "Example");
    assert_eq!(collection.description, None);
    assert_eq!(collection.folders[0].name, "Users");
    assert_eq!(collection.requests[0].name, "Health");
}

#[test]
fn description_may_be_missing() {
    let mut value = file_value();
    value["collection"]
        .as_object_mut()
        .unwrap()
        .remove("description");
    assert_eq!(decode_value(&value).unwrap().description, None);
}

#[test]
fn rejects_files_that_are_not_collections() {
    let message = "The file is not a banqeer collection.";
    assert_parse(decode(b"not json"), message);
    assert_parse(decode(b"[]"), message);
    assert_parse(decode(&[0xff, 0xfe]), message);

    let mut value = file_value();
    value["format"] = json!("postman");
    assert_parse(decode_value(&value), message);

    let mut value = file_value();
    value["collection"]["extra"] = json!(true);
    assert_parse(decode_value(&value), message);

    let mut value = file_value();
    value["collection"]["requests"][0]["request"]["method"] = json!("TRACE");
    assert_parse(decode_value(&value), message);

    let mut value = file_value();
    value["collection"]["folders"][0]["requests"][0]["request"]["body"] = json!({ "type": "json" });
    assert_parse(decode_value(&value), message);

    let mut value = file_value();
    value["collection"]["requests"] = json!({});
    assert_parse(decode_value(&value), message);
}

#[test]
fn checks_the_version() {
    let message = "The file is not a banqeer collection.";
    for version in [json!(0), json!("1"), json!(1.5), json!(-1)] {
        let mut value = file_value();
        value["version"] = version;
        assert_parse(decode_value(&value), message);
    }
    let mut value = file_value();
    value.as_object_mut().unwrap().remove("version");
    assert_parse(decode_value(&value), message);

    let mut value = file_value();
    value["version"] = json!(2);
    value["collection"]["futureField"] = json!({ "anything": true });
    assert_parse(
        decode_value(&value),
        "This collection file was made by a newer version of banqeer.",
    );
}

#[test]
fn limits_folder_depth() {
    let deepest = CollectionFile::new(collection(nested(MAX_FOLDER_DEPTH)));
    let decoded = decode(&encode(&deepest).unwrap()).unwrap();
    assert_eq!(decoded, deepest.collection);

    let too_deep = CollectionFile::new(collection(nested(MAX_FOLDER_DEPTH + 1)));
    assert_parse(
        decode(&encode(&too_deep).unwrap()),
        "The collection file is too deeply nested.",
    );

    // An empty folder at the limit does not count as deeper.
    let mut at_limit = nested(MAX_FOLDER_DEPTH);
    let mut folder = &mut at_limit[0];
    while !folder.folders.is_empty() {
        folder = &mut folder.folders[0];
    }
    folder.folders = vec![];
    assert!(decode(&encode(&CollectionFile::new(collection(at_limit))).unwrap()).is_ok());
}

#[test]
fn rejects_items_without_a_name() {
    let message = "The collection file has an item without a name.";
    let paths: [&[&str]; 3] = [
        &["collection", "name"],
        &["collection", "folders", "0", "name"],
        &[
            "collection",
            "folders",
            "0",
            "folders",
            "0",
            "requests",
            "0",
            "name",
        ],
    ];
    for path in paths {
        let mut value = file_value();
        let mut target = &mut value;
        for key in path {
            target = match key.parse::<usize>() {
                Ok(index) => &mut target[index],
                Err(_) => &mut target[*key],
            };
        }
        *target = json!("  ");
        assert_parse(decode_value(&value), message);
    }
}

#[test]
fn error_messages_never_contain_file_content() {
    let mut value = file_value();
    value["collection"]["requests"][0]["request"]["auth"] =
        json!({ "type": "bearer", "token": "secret-token", "extra": 1 });
    let error = decode_value(&value).unwrap_err();
    let text = serde_json::to_string(&error).unwrap();
    assert!(!text.contains("secret-token"));
    assert!(!text.contains("extra"));
}
