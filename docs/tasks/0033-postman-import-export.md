# 0033. Postman collection import and export

- Status: Done
- Assigned agent: senior-implementer (Rust codec + UI)
- Related ADRs: 0008, 0010, 0018
- Related docs: `docs/architecture/ipc-contracts.md#import-and-export`

## Goal

Import Postman Collection v2.1 files as new collections and export a
collection as a Postman v2.1 file, from a new, low-key Settings page.

## Scope

In scope:
- `codecs/postman.rs` (+ tests): Postman JSON ⇄ `FileCollection`, with
  warnings (ADR-0018 mapping).
- Commands `postman_import`, `postman_export`; Zod schemas and wrappers.
- Settings → **Import & export** page with a Postman card: Import (file
  dialog, `.json`) and Export (collection select + save dialog). Results
  and warnings as notifications ("Imported "X" from Postman", "3 scripts and
  2 examples were skipped").
- ADR-0018, `ipc-contracts.md`, `mvp.md`, folder structure notes; `0032`
  set to Done.

Out of scope:
- OpenAPI (task 0034), Postman environments, request descriptions and
  examples (no fields yet).

## Acceptance criteria

- [x] Rust tests: a sample v2.1 collection with folders, every body mode,
      every supported auth, inherited auth, disabled params / headers,
      scripts and examples (skipped with counted warnings); v2.0 file;
      not-a-Postman file → `parse`; export round trip (banqeer → Postman →
      banqeer keeps the collection).
- [x] Frontend tests: the page, import and export flows, warnings shown.
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [x] Manual check (user): import a real Postman export (194 requests,
      headers checked, 2026-12-12). Export into Postman not checked yet.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Implementation notes

- Postman files are read as `serde_json::Value` (the format is loose):
  string or object URLs, header blocks as one string, v2.0 auth objects,
  URLs built from `host` / `path` when `raw` is missing.
- Inherited auth is resolved while walking the tree: the collection's auth,
  then each folder's (`noauth` stops it), copied onto requests without
  their own. Unsupported auth types become "No Auth" and are counted.
- Query parameters come from `url.query` (disabled ones kept); without it,
  from the raw URL, kept as written. A `#fragment` is dropped.
- Export writes `url.raw` with the enabled parameters plus the full `query`
  list, `noauth` explicitly (so Postman does not inherit), and a
  `Content-Type` header for raw types Postman has no language for.
- Settings → **Import & export** is the only place Postman appears; the
  export uses the first collection unless another is chosen. Results are
  notifications; the imported collection is expanded in the tree.
