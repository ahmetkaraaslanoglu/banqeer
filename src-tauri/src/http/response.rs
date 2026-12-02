//! Response processing (ADR-0006): headers as an ordered list, chunked body
//! read into a temporary file with a hard limit and a 2 MiB preview, and
//! text/binary classification. Nothing here logs headers or bodies.

use std::path::Path;

use reqwest::header::{CONTENT_TYPE, HeaderMap};
use tokio::io::AsyncWriteExt;

use crate::error::{AppError, NetworkErrorKind};
use crate::models::http::{ResponseBody, ResponseHeader};

/// Text previews (and the in-memory buffer) hold at most 2 MiB.
pub const PREVIEW_LIMIT: usize = 2 * 1024 * 1024;
/// Bodies above 100 MiB fail with `network` / `bodyTooLarge`.
pub const BODY_LIMIT: u64 = 100 * 1024 * 1024;

/// What was read from the body.
pub struct ReadBody {
    /// Decoded bytes written to the file.
    pub size: u64,
    /// The first `PREVIEW_LIMIT` bytes.
    pub preview: Vec<u8>,
}

/// Headers in `HeaderMap` iteration order (all values of a name together,
/// in insertion order), duplicates kept; non-UTF-8 values decoded lossily.
pub fn header_list(headers: &HeaderMap) -> Vec<ResponseHeader> {
    headers
        .iter()
        .map(|(name, value)| ResponseHeader {
            key: name.as_str().to_owned(),
            value: String::from_utf8_lossy(value.as_bytes()).into_owned(),
        })
        .collect()
}

/// The `Content-Type` header, if any.
pub fn content_type(headers: &HeaderMap) -> Option<String> {
    headers
        .get(CONTENT_TYPE)
        .map(|value| String::from_utf8_lossy(value.as_bytes()).into_owned())
}

/// Streams the body into `file`, keeping the first `PREVIEW_LIMIT` bytes.
/// Stops with `bodyTooLarge` above `limit`. The caller deletes the file on
/// any error.
pub async fn read_body(
    response: &mut reqwest::Response,
    file: &Path,
    limit: u64,
) -> Result<ReadBody, AppError> {
    let mut out = tokio::io::BufWriter::new(tokio::fs::File::create(file).await?);
    let mut size: u64 = 0;
    let mut preview = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(super::map_reqwest_error)? {
        size += chunk.len() as u64;
        if size > limit {
            return Err(AppError::network(
                NetworkErrorKind::BodyTooLarge,
                "The response body is larger than 100 MB.",
            ));
        }
        if preview.len() < PREVIEW_LIMIT {
            let take = (PREVIEW_LIMIT - preview.len()).min(chunk.len());
            preview.extend_from_slice(&chunk[..take]);
        }
        out.write_all(&chunk).await?;
    }
    out.flush().await?;
    Ok(ReadBody { size, preview })
}

/// Lower-case media type without parameters (`text/html`).
fn essence(content_type: &str) -> String {
    content_type
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase()
}

fn charset(content_type: &str) -> Option<&str> {
    content_type.split(';').skip(1).find_map(|param| {
        let (key, value) = param.split_once('=')?;
        key.trim()
            .eq_ignore_ascii_case("charset")
            .then(|| value.trim().trim_matches('"'))
    })
}

fn is_textual(essence: &str) -> bool {
    essence.starts_with("text/")
        || matches!(
            essence,
            "application/json"
                | "application/xml"
                | "application/javascript"
                | "application/x-www-form-urlencoded"
        )
        || essence.ends_with("+json")
        || essence.ends_with("+xml")
}

/// Length of the valid UTF-8 prefix when `bytes` is valid UTF-8 except for
/// an incomplete sequence at the very end (allowed only when `truncated`).
fn utf8_prefix(bytes: &[u8], truncated: bool) -> Option<usize> {
    match std::str::from_utf8(bytes) {
        Ok(_) => Some(bytes.len()),
        Err(error) if truncated && error.error_len().is_none() => Some(error.valid_up_to()),
        Err(_) => None,
    }
}

/// Classifies the body and builds the inline preview.
pub fn classify(content_type: Option<&str>, preview: &[u8], size: u64) -> ResponseBody {
    let truncated = size > preview.len() as u64;
    let text = match content_type {
        Some(content_type) => is_textual(&essence(content_type)),
        None => utf8_prefix(preview, truncated).is_some(),
    };
    if !text {
        return ResponseBody::Binary {};
    }

    let encoding = content_type
        .and_then(charset)
        .and_then(|label| encoding_rs::Encoding::for_label(label.as_bytes()))
        .unwrap_or(encoding_rs::UTF_8);
    let text = if encoding == encoding_rs::UTF_8 {
        let end = utf8_prefix(preview, truncated).unwrap_or(preview.len());
        String::from_utf8_lossy(&preview[..end]).into_owned()
    } else {
        encoding.decode_without_bom_handling(preview).0.into_owned()
    };
    ResponseBody::Text { text, truncated }
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::header::HeaderValue;

    fn text(body: ResponseBody) -> (String, bool) {
        match body {
            ResponseBody::Text { text, truncated } => (text, truncated),
            ResponseBody::Binary {} => panic!("expected text"),
        }
    }

    #[test]
    fn classifies_by_content_type() {
        let textual = [
            "text/plain",
            "text/html; charset=utf-8",
            "TEXT/CSV",
            "application/json",
            "application/xml",
            "application/javascript",
            "application/x-www-form-urlencoded",
            "application/problem+json",
            "application/atom+xml; charset=utf-8",
        ];
        for content_type in textual {
            assert!(
                matches!(
                    classify(Some(content_type), b"x", 1),
                    ResponseBody::Text { .. }
                ),
                "{content_type}"
            );
        }
        let binary = [
            "image/png",
            "application/octet-stream",
            "application/pdf",
            "application/zip",
            "",
        ];
        for content_type in binary {
            assert_eq!(
                classify(Some(content_type), b"x", 1),
                ResponseBody::Binary {},
                "{content_type}"
            );
        }
    }

    #[test]
    fn without_content_type_utf8_is_text() {
        assert_eq!(
            text(classify(None, "çay".as_bytes(), 4)),
            ("çay".to_owned(), false)
        );
        assert_eq!(
            classify(None, &[0xff, 0xfe, 0x00], 3),
            ResponseBody::Binary {}
        );
    }

    #[test]
    fn decodes_the_declared_charset() {
        let bytes = [0x49, 0xFE, 0x4B]; // "IşK" in ISO-8859-9
        assert_eq!(
            text(classify(Some("text/plain; charset=ISO-8859-9"), &bytes, 3)).0,
            "IşK"
        );
        assert_eq!(
            text(classify(
                Some("text/plain; Charset=\"windows-1254\""),
                &bytes,
                3
            ))
            .0,
            "IşK"
        );
        assert_eq!(
            text(classify(
                Some("text/plain; charset=unknown-x"),
                "ğ".as_bytes(),
                2
            ))
            .0,
            "ğ"
        );
    }

    #[test]
    fn truncation_cuts_at_a_character_boundary() {
        // "aç" is 3 bytes; a preview cut after the first byte of "ç".
        let preview = &"aç".as_bytes()[..2];
        assert_eq!(
            text(classify(Some("text/plain"), preview, 3)),
            ("a".to_owned(), true)
        );
        assert_eq!(text(classify(None, preview, 3)), ("a".to_owned(), true));
        // Not truncated: an incomplete sequence is invalid.
        assert_eq!(classify(None, preview, 2), ResponseBody::Binary {});
    }

    #[test]
    fn invalid_utf8_text_is_decoded_lossily() {
        assert_eq!(
            text(classify(Some("text/plain"), &[b'a', 0xff], 2)).0,
            "a\u{fffd}"
        );
    }

    #[test]
    fn header_list_keeps_duplicates_and_lossy_values() {
        let mut headers = HeaderMap::new();
        headers.append("set-cookie", HeaderValue::from_static("a=1"));
        headers.append("content-type", HeaderValue::from_static("text/plain"));
        headers.append("set-cookie", HeaderValue::from_static("b=2"));
        headers.append("x-raw", HeaderValue::from_bytes(&[b'a', 0xff]).unwrap());
        let list = header_list(&headers);
        let pairs: Vec<(&str, &str)> = list
            .iter()
            .map(|header| (header.key.as_str(), header.value.as_str()))
            .collect();
        assert_eq!(
            pairs,
            [
                ("set-cookie", "a=1"),
                ("set-cookie", "b=2"),
                ("content-type", "text/plain"),
                ("x-raw", "a\u{fffd}")
            ]
        );
        assert_eq!(content_type(&headers).as_deref(), Some("text/plain"));
        assert_eq!(content_type(&HeaderMap::new()), None);
    }
}
