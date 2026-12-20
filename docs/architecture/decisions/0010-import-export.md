# 0010. Import and export formats

- Status: Accepted (Postman Collection v2.1 import / export added by
  [ADR-0018](0018-postman-import-export.md); OpenAPI 3 import / export by
  [ADR-0019](0019-openapi-import-export.md); file format version 2 with
  descriptions and examples by [ADR-0020](0020-descriptions-and-examples.md))
- Date: 2026-11-27

## Context

The MVP includes cURL import/export and collection import/export. Open
questions Q4 (format) and Q14 (where cURL parsing lives).

## Decision

- **cURL in Rust** (`codecs/curl.rs`), next to the request builder, so export
  matches what Send does.
  - Import supports: URL, `-X/--request`, `-H/--header`, `-d/--data`,
    `--data-raw`, `--data-binary`, `--data-urlencode`, `-F/--form`,
    `-u/--user`, `-G/--get`, `-I/--head`, `-A/--user-agent`, `-e/--referer`,
    `-b/--cookie` (as a `Cookie` header). Flags like `-L`, `-k`, `-s`,
    `--compressed` are accepted and ignored. Unknown flags produce warnings,
    not failures.
  - Export produces a single-line POSIX shell command with single-quote
    escaping, optionally with variables resolved.
  - Tokenizing uses `shell-words`.
- **Collections: banqeer-native JSON only**, with a header
  `{ "format": "banqeer.collection", "version": 1 }` and the collection tree
  using the IPC `RequestDraft` shape. Import always creates a new collection
  with new ids.
- Postman, Insomnia, OpenAPI, and HAR import are out of the MVP.
- Environments are not exported in the MVP.

## Alternatives considered

- **cURL parsing in TypeScript:** export would still need Rust-side resolution;
  splitting import and export across languages invites mismatches.
- **Postman Collection v2.1 as the native format:** good interoperability but
  a large, loosely specified format; mapping it fully is more work than the
  rest of import/export.

## Consequences

- Users moving from Postman cannot import their collections in the MVP.
- The versioned header allows a future format version or third-party
  importers through a new ADR.
