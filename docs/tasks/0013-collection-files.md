# 0013. Collection import and export

- Status: In review
- Assigned agent: senior-implementer (file format, SQLx transaction, file
  I/O, IPC, Zustand)
- Related ADRs: 0004, 0005, 0008, 0009, 0010, 0011
- Related docs: `docs/product/mvp.md` (Import and export),
  `docs/architecture/decisions/0010-import-export.md`,
  `docs/architecture/ipc-contracts.md#import-and-export`,
  `docs/architecture/system-overview.md` (sections 12, 13),
  `docs/tasks/0008-collections.md`

## Goal

Let the user move a collection between machines or share it: write one
collection with all its folders and saved requests to a Banqeer collection
file (JSON v1, ADR-0010), and read such a file back as a new collection.
This finishes the MVP's import/export section.

## Scope

In scope:
- `codecs/collection.rs`: the file types, `encode`, `decode` (format,
  version, and content checks).
- `db/collection_files.rs`: read one collection with every request draft
  for export; insert a decoded collection with new ids in one transaction.
- `commands/import_export.rs`: `collection_export`, `collection_import`;
  registered in `lib.rs`.
- Frontend: wrappers in `lib/ipc/commands/collections.ts`, collections
  store actions `exportCollection(id)` and `importCollection()` with the
  native file dialogs.
- An example file `fixtures/collections/example.banqeer.json` checked by
  Rust (format documentation by example).
- Doc updates (file format in `ipc-contracts.md`).

Out of scope:
- Menu items, buttons, and the secret warning dialog before export (UI task;
  the store actions are what the UI calls).
- Postman, Insomnia, OpenAPI, HAR (ADR-0010: not in the MVP).
- Environments (ADR-0010: not exported in the MVP).
- Exporting a single folder or request, or importing into an existing
  collection.

## Specification

### File format (`codecs/collection.rs`)

```json
{
  "format": "banqeer.collection",
  "version": 1,
  "collection": {
    "name": "Example API",
    "description": null,
    "folders": [
      { "name": "Users", "folders": [], "requests": [ { "name": "List users", "request": { "...": "RequestDraft" } } ] }
    ],
    "requests": [ { "name": "Health", "request": { "...": "RequestDraft" } } ]
  }
}
```

- Types: `CollectionFile { format, version, collection: FileCollection }`,
  `FileCollection { name, description, folders: Vec<FileFolder>, requests: Vec<FileRequest> }`,
  `FileFolder { name, folders, requests }`, `FileRequest { name, request: RequestDraft }`.
  camelCase, `deny_unknown_fields`; `description` may be missing (→ `null`).
- No ids, timestamps, or sort orders: array order is the order, and import
  creates new ids (ADR-0010).
- `request` is the IPC `RequestDraft` shape, so a draft that the app would
  reject on IPC is rejected in a file too. Auth values and binary body file
  paths are written as stored (system-overview section 12: the UI warns
  before export).
- `encode(&CollectionFile) -> Vec<u8>`: pretty-printed JSON (2 spaces),
  UTF-8, trailing newline.
- `decode(bytes) -> Result<FileCollection, AppError>`, every failure is
  `parse` with a fixed message and no file content:
  - not JSON, or not the shape above (unknown field, wrong type) → "The
    file is not a Banqeer collection.";
  - `format` other than `banqeer.collection` → same message;
  - `version` greater than 1 → "This collection file was made by a newer
    version of Banqeer."; `version` 0 or missing → not a collection;
  - folders nested deeper than 32 levels → "The collection file is too
    deeply nested.";
  - an empty (after trim) collection, folder, or request name → "The
    collection file has an item without a name."
  Names are trimmed on import (as `normalize_name` does).
  `format` and `version` are checked before the rest, so a newer version
  with new fields gets the "newer version" message, not "not a collection".

### Database (`db/collection_files.rs`)

- `export_collection(pool, id) -> Result<FileCollection, AppError>`: the
  tree of collection `id` with every saved request's draft, folders and
  requests in `sort_order`; unknown id → `not_found`. One read transaction
  so the file is a consistent snapshot.
- `import_collection(pool, &FileCollection) -> Result<CollectionTree, AppError>`:
  one transaction; the collection is placed last (like `create_collection`),
  folders and requests get new ids and `sort_order` from their array index;
  returns the new tree. A failure leaves nothing behind.
- Shared helpers in `db/collections.rs` (`new_id`, `encode`, tree loading)
  become `pub(super)`; no behavior change.

### Commands (`commands/import_export.rs`)

- `collection_export(collection_id: String, file_path: String) -> ()`:
  - `file_path` must be absolute → else `validation` (`field = "filePath"`);
  - writes to `<file_path>.banqeer-part` in the same folder, then renames
    over `file_path` (as task 0011), the part file removed on failure; write
    failures → `io` without the path in the message.
- `collection_import(file_path: String) -> CollectionTree`:
  - `file_path` must be absolute → `validation` (`field = "filePath"`);
  - files over 50 MiB → `validation` (`field = "filePath"`, "The collection
    file is too large.") without reading them;
  - read failure → `io`; then `decode`, then `import_collection`.
- File I/O runs off the async runtime (`tokio::fs` or `spawn_blocking`).
- Never log file paths, names, or drafts.

### Frontend

- `src/lib/ipc/commands/collections.ts`: `exportCollection(collectionId, filePath)`
  (`z.null()`), `importCollection(filePath)` (`CollectionTreeSchema`).
- `src/features/collections/store.ts`:
  - `exportCollection(id): Promise<string | null>`: opens `save` from
    `@tauri-apps/plugin-dialog` with `defaultPath` =
    `collectionFileName(name)` and a JSON filter; cancel → `null` with no
    error; success → the chosen path; failure → `error` set, `null`.
  - `importCollection(): Promise<CollectionTree | null>`: opens `open` with
    a JSON filter (one file, no directories); cancel → `null`; success →
    reloads the tree and returns the new collection; failure → `error`,
    `null`. Uses the store's existing `saving` flag like other mutations.
  - `collectionFileName(name)` (exported, pure): the name with characters
    not allowed in file names (`/ \ : * ? " < > |` and control characters)
    replaced by `-`, trimmed, at most 100 characters, `collection` when
    empty, plus `.banqeer.json`.

### Example file

`fixtures/collections/example.banqeer.json`: a hand-written v1 file with a
nested folder and every body type and auth type. A Rust test decodes it and
checks that `encode(decode(file))` gives the same JSON value.

## Files expected to change

- `src-tauri/src/codecs/collection.rs` (create; tests may live in
  `codecs/collection_tests.rs`), `codecs/mod.rs`
- `src-tauri/src/db/collection_files.rs` (create; tests may live in a
  separate file), `db/mod.rs`, `db/collections.rs` (visibility only)
- `src-tauri/src/commands/import_export.rs`, `src-tauri/src/lib.rs`
- `fixtures/collections/example.banqeer.json` (create)
- `src/lib/ipc/commands/collections.ts` (+ test)
- `src/features/collections/store.ts` (+ test, optionally a new
  `src/features/collections/files.test.ts`)
- `docs/architecture/ipc-contracts.md`, `docs/architecture/folder-structure.md`,
  `docs/tasks/0013-collection-files.md`; status of `0012` set to Done

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies, no migration, no capability change
  (`dialog:allow-open` and `dialog:allow-save` are granted).
- Must not change: accepted ADRs, existing IPC shapes and fixtures.
- Never log paths, names, drafts, or file contents.

## Acceptance criteria

- [x] Tests cover:
  - codec: encode shape (header, order, pretty, newline); decode of the
    example file and round trip; not JSON, wrong format, unknown field,
    version 0 / missing / 2 (newer message even with unknown fields),
    nesting over 32, empty names, invalid draft;
  - database: export of a nested collection in sort order with drafts;
    unknown id → `not_found`; import creates new ids, places the
    collection last, keeps order and drafts; export → import gives an
    equal tree (except ids and timestamps); a failing import writes
    nothing;
  - commands: relative paths → `validation`; export writes the file and
    leaves no part file; export into a missing folder → `io` with no part
    file; import of a too large file → `validation`; missing file → `io`;
    bad file → `parse`;
  - Vitest: wrappers (names and args), `collectionFileName`, store export
    (dialog cancelled, success, failure) and import (dialog cancelled,
    success reloads, failure).
- [x] `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
      `cargo test` pass; `pnpm typecheck && pnpm lint && pnpm test` pass.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- Import never reuses ids from a file; the file has none.
- Export writes through a part file and a rename.
- Auth values are exported as stored; the warning is the UI's job.

## Implementation notes

- `decode` parses into a JSON value first and checks `format` and
  `version` before the typed parse, which gives the "newer version" message
  even when a future file has new fields.
- Export builds the file from one read transaction; folders and requests
  are grouped by parent and consumed while building, so a corrupt cycle
  cannot loop. Import inserts with a stack instead of recursion.
- Helpers in `db/collections.rs` (`new_id`, `encode`, row types and
  converters, `collection_in`, `trees_in`, `collection_not_found`) became
  `pub(super)`; no behavior change.
- `import_collection` trims names again and returns `validation` for an
  empty one (only reachable without `decode`); the test for "a failing
  import writes nothing" uses that.
- Export does not limit folder depth; a tree deeper than 32 levels (only
  possible by nesting folders by hand) exports but would not import.
- Store export does not touch the `saving` flag or reload the tree (nothing
  in the database changes); import uses the same path as other mutations.
- Store tests are in `src/features/collections/files.test.ts`.

