# 0018. Postman collection import and export

- Status: Accepted
- Date: 2026-12-12
- Updates: [ADR-0010](0010-import-export.md)

## Context

ADR-0010 kept collection files banqeer-native and left Postman import out
of the MVP. After v1.0.0 the user decided (2026-12-12) that banqeer should
read and write Postman collections, because Postman is the industry's
common exchange format, while keeping the feature low-key in the UI: Postman
is a competitor and should not be promoted.

## Decision

- **Format:** Postman Collection **v2.1** (also read v2.0, which differs
  only in details we do not use). Import reads a `.json` file; export
  writes one. banqeer's own format stays the native one.
- **In Rust:** `codecs/postman.rs` converts between Postman JSON and the
  existing collection-file model (`FileCollection`), so import reuses the
  native import path (one transaction, new ids, placed last) and export
  reuses the native export query. No new dependency (`serde_json`).
- **Mapping (import):**
  - `item` with `item` → folder; with `request` → request. Names trimmed.
  - Method; URL from `url` (string or object): query parameters become
    `params` (disabled ones kept, disabled); the rest of `url.raw` is the
    URL. `{{variables}}` and `:path` segments are kept as written.
  - Headers with their enabled state.
  - Body: `raw` with language `json` → JSON; other `raw` → raw with the
    matching content type; `urlencoded` → form; `formdata` → multipart
    (text and file parts); `file` → binary; `none` → none.
  - Auth: `noauth`, `basic`, `bearer`, `apikey` (header or query).
    Postman's inherited auth (from a folder or the collection) is copied
    onto each request that inherits it, since banqeer has request-level
    auth only (MVP scope).
  - Not supported, skipped with a warning (counted, never quoting
    content): scripts (`event`), collection variables, saved example
    responses, GraphQL bodies, other auth types, request descriptions.
- **Mapping (export):** the reverse, one request per item, folders as
  nested items, auth written on each request, the URL as `raw` plus the
  `query` list (disabled parameters kept as disabled). Secrets in saved
  drafts are exported as they are stored, like banqeer's own export
  (ADR-0008); the UI warns about auth values as it does today.
- **Limits:** the same as native import (50 MiB, folders up to 32 levels).
- **Placement:** a new Settings page, **Import & export**, with a Postman
  card: "Import Postman collection" and "Export as Postman collection"
  (pick a collection). Postman is not mentioned anywhere else in the app
  (no menus, no empty states, no activity bar button). OpenAPI joins this
  page later through its own ADR.
- **Commands:** `postman_import { filePath } → { collection, warnings }`
  and `postman_export { collectionId, filePath }`; contracts in
  `ipc-contracts.md`.

## Alternatives considered

- **Parse Postman in TypeScript:** splits import logic across languages;
  the native import already lives in Rust.
- **Map Postman fully (scripts, examples, variables):** banqeer has no
  scripting, examples, or collection variables yet; skipped items are
  reported instead of silently lost.
- **Put the buttons in the Collections menus:** promotes a competitor in
  the main workflow, against the user's wish.

## Consequences

- People moving from Postman can bring their collections; teams can still
  hand Postman files to colleagues.
- `docs/product/mvp.md`: Postman import / export moves from "out of scope"
  to "added after v1.0 (ADR-0018)".
- When request descriptions and examples exist, the mapping is extended to
  carry them.
