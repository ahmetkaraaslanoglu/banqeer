//! Request-level auth (ADR-0006), applied to the resolved draft.

use reqwest::header::{AUTHORIZATION, HeaderName, HeaderValue};

use crate::error::AppError;
use crate::models::request::{ApiKeyLocation, Auth};

/// What an `Auth` adds to the request.
#[derive(Debug, PartialEq, Eq)]
pub enum AuthEffect {
    None,
    /// Replaces every manual header with the same name.
    Header(HeaderName, HeaderValue),
    /// Appended as the last query parameter.
    Query {
        key: String,
        value: String,
    },
}

/// Turns the resolved `auth` into a header or query parameter.
pub fn apply(auth: &Auth) -> Result<AuthEffect, AppError> {
    match auth {
        Auth::None {} => Ok(AuthEffect::None),
        Auth::Basic { username, password } => {
            let encoded = base64(format!("{username}:{password}").as_bytes());
            Ok(AuthEffect::Header(
                AUTHORIZATION,
                sensitive(&format!("Basic {encoded}"), "auth.password")?,
            ))
        }
        Auth::Bearer { token } => Ok(AuthEffect::Header(
            AUTHORIZATION,
            sensitive(&format!("Bearer {token}"), "auth.token")?,
        )),
        Auth::ApiKey {
            key,
            value,
            location,
        } => {
            if key.is_empty() {
                return Err(AppError::validation(
                    "auth.key",
                    "The API key name is required.",
                ));
            }
            match location {
                ApiKeyLocation::Header => {
                    let name = HeaderName::from_bytes(key.as_bytes()).map_err(|_| {
                        AppError::validation(
                            "auth.key",
                            "The API key name is not a valid header name.",
                        )
                    })?;
                    Ok(AuthEffect::Header(name, sensitive(value, "auth.value")?))
                }
                ApiKeyLocation::Query => Ok(AuthEffect::Query {
                    key: key.clone(),
                    value: value.clone(),
                }),
            }
        }
    }
}

fn sensitive(value: &str, field: &str) -> Result<HeaderValue, AppError> {
    let mut header = HeaderValue::from_str(value).map_err(|_| {
        AppError::validation(
            field,
            "The value contains characters a header cannot carry.",
        )
    })?;
    header.set_sensitive(true);
    Ok(header)
}

/// Standard base64 with padding (RFC 4648), for Basic auth.
fn base64(input: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b = [
            chunk[0],
            chunk.get(1).copied().unwrap_or(0),
            chunk.get(2).copied().unwrap_or(0),
        ];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        for (i, shift) in [18, 12, 6, 0].into_iter().enumerate() {
            if i <= chunk.len() {
                out.push(char::from(ALPHABET[((n >> shift) & 0x3f) as usize]));
            } else {
                out.push('=');
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;

    fn header(effect: AuthEffect) -> (String, String) {
        match effect {
            AuthEffect::Header(name, value) => {
                assert!(value.is_sensitive());
                (name.to_string(), value.to_str().unwrap().to_owned())
            }
            other => panic!("expected a header, got {other:?}"),
        }
    }

    #[test]
    fn base64_matches_rfc_4648_vectors() {
        let cases = [
            ("", ""),
            ("f", "Zg=="),
            ("fo", "Zm8="),
            ("foo", "Zm9v"),
            ("foob", "Zm9vYg=="),
            ("fooba", "Zm9vYmE="),
            ("foobar", "Zm9vYmFy"),
        ];
        for (input, expected) in cases {
            assert_eq!(base64(input.as_bytes()), expected, "{input}");
        }
    }

    #[test]
    fn none_adds_nothing() {
        assert_eq!(apply(&Auth::None {}).unwrap(), AuthEffect::None);
    }

    #[test]
    fn basic_encodes_username_and_password() {
        let auth = Auth::Basic {
            username: "Aladdin".into(),
            password: "open sesame".into(),
        };
        assert_eq!(
            header(apply(&auth).unwrap()),
            (
                "authorization".to_owned(),
                "Basic QWxhZGRpbjpvcGVuIHNlc2FtZQ==".to_owned()
            )
        );
    }

    #[test]
    fn basic_encodes_utf8_credentials() {
        let auth = Auth::Basic {
            username: "çağrı".into(),
            password: "ş".into(),
        };
        let (_, value) = header(apply(&auth).unwrap());
        assert_eq!(value, format!("Basic {}", base64("çağrı:ş".as_bytes())));
    }

    #[test]
    fn bearer_sets_the_token() {
        let auth = Auth::Bearer {
            token: "abc".into(),
        };
        assert_eq!(
            header(apply(&auth).unwrap()),
            ("authorization".to_owned(), "Bearer abc".to_owned())
        );
    }

    #[test]
    fn bearer_rejects_newlines() {
        let error = apply(&Auth::Bearer {
            token: "a\nb".into(),
        })
        .unwrap_err();
        assert_eq!(error.code, ErrorCode::Validation);
        assert_eq!(error.details.unwrap()["field"], "auth.token");
    }

    #[test]
    fn api_key_in_header_or_query() {
        let in_header = Auth::ApiKey {
            key: "X-Api-Key".into(),
            value: "v".into(),
            location: ApiKeyLocation::Header,
        };
        assert_eq!(
            header(apply(&in_header).unwrap()),
            ("x-api-key".to_owned(), "v".to_owned())
        );

        let in_query = Auth::ApiKey {
            key: "api_key".into(),
            value: "v w".into(),
            location: ApiKeyLocation::Query,
        };
        assert_eq!(
            apply(&in_query).unwrap(),
            AuthEffect::Query {
                key: "api_key".into(),
                value: "v w".into()
            }
        );
    }

    #[test]
    fn api_key_rejects_empty_and_invalid_names() {
        for (key, location) in [
            ("", ApiKeyLocation::Header),
            ("", ApiKeyLocation::Query),
            ("bad key", ApiKeyLocation::Header),
        ] {
            let error = apply(&Auth::ApiKey {
                key: key.into(),
                value: "v".into(),
                location,
            })
            .unwrap_err();
            assert_eq!(error.details.unwrap()["field"], "auth.key");
        }
    }
}
