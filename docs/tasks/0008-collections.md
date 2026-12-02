# 0008. Collections, folders, and saved requests

- Status: In review
- Assigned agent: senior-implementer (SQLx transactions, tree building,
  IPC, Zod, Zustand)
- Related ADRs: 0004, 0005, 0008, 0009, 0011
- Related docs: `docs/product/mvp.md` (Organization),
  `docs/architecture/database-schema.md#collections`,
  `docs/architecture/ipc-contracts.md#collections-folders-requests`,
  `docs/tasks/0004-request-draft-variables.md`

## Goal

Let requests be saved and organized below the UI: collections that contain
nestable folders and saved requests, with create, rename, duplicate, move,
and delete for each (the MVP "Organization" section). Tabs, cURL import, and
collection import/export build on this.

## Scope

In scope:
- `models/collection.rs`: `Collection`, `Folder`, `SavedRequest`,
  `RequestSummary`, `FolderNode`, `CollectionTree`, command inputs, name
  validation.
- `db/collections.rs`: every query and transaction for the 14 commands,
  including the tree build, deep copies, and `item_move`.
- `commands/collections.rs`: the 14 commands; registered in `lib.rs`.
- Frontend: `lib/ipc/schemas/collection.ts`,
  `lib/ipc/commands/collections.ts`, `features/collections/store.ts`
  (Zustand), with tests.
- IPC contract fixtures `collection_tree.json` and `saved_request.json`.
- Doc updates (contract notes, bootstrap notes).

Out of scope:
- Sidebar tree UI, drag and drop, context menus, rename inputs (UI task).
- Opening a saved request in a tab and "save" from a tab (tabs task; it
  calls `request_save`).
- Collection import/export (ADR-0010, own task), cURL import.
- Auth or variables at folder/collection level (not in the MVP).
- Reordering collections themselves (no command in the contract; new
  collections go last).

## Specification

### General rules

- Names (collection, folder, request) are stored trimmed and must not be
  empty after trimming, else `validation` with `field = "name"`. Duplicate
  names are allowed (siblings may share a name).
- `description` is stored trimmed; empty or missing → `NULL`.
- Ids are `Uuid::now_v7()`; `created_at` / `updated_at` use `now_sql!()`.
  Every change to a row (rename, save, move) sets its `updated_at`.
- Ordering: within one parent, folders and requests are two separate
  sibling lists, each ordered by `sort_order` (then `id`). Matching the tree
  shape, `item_move.index` is a position within the list of the moved kind.
- A new collection, folder, or request is placed last in its list
  (`MAX(sort_order) + 1`, or 0). Deletes leave gaps; gaps are harmless
  because only the order matters.
- Unknown ids → `not_found` (message names the kind, never the value).
  Corrupt JSON in a `requests` column → `database` error ("A saved request
  could not be read."), never a panic.
- Messages never contain names, URLs, or other values (auth may hold
  secrets, ADR-0008).

### Rust: `models/collection.rs`

Shapes as in `ipc-contracts.md#shared-types`, camelCase,
`deny_unknown_fields`:
- `Collection { id, name, description: Option<String>, sort_order: i64, created_at, updated_at }`
- `Folder { id, collection_id, parent_folder_id: Option<String>, name, sort_order, created_at, updated_at }`
- `SavedRequest { id, collection_id, folder_id: Option<String>, name, sort_order, draft: RequestDraft, created_at, updated_at }`
- `RequestSummary { id, name, method: HttpMethod, sort_order }`
- `FolderNode { #[serde(flatten)] folder: Folder, folders: Vec<FolderNode>, requests: Vec<RequestSummary> }`
  and `CollectionTree` the same with `Collection` (flatten plus
  `deny_unknown_fields` does not work in serde, so these two are
  serialize-only or written out field by field; the implementer picks the
  one that keeps the fixture test exact).
- `ItemKind { Folder, Request }` (`"folder"` / `"request"`).
- Inputs for `request_save` and `item_move` as structs
  (`SaveRequestInput`, `MoveItemInput`).

### Rust: `db/collections.rs`

The request draft maps to columns: `method`, `url` (stored exactly as in the
draft), `params_json`, `headers_json`, `body_json`, `auth_json`.

- `list`: all collections by `sort_order` with their full tree, from three
  queries (collections, folders, request summaries) assembled in Rust. No
  JSON column is parsed.
- `create_collection(name, description)`, `update_collection(id, name, description)`
  (`description` missing → `NULL`), `delete_collection(id)` (folders and
  requests go through `ON DELETE CASCADE`; `history_entries.request_id` and
  `tabs.request_id` become `NULL` via their FKs).
- `create_folder(collection_id, parent_folder_id, name)`: the parent folder
  must exist and belong to `collection_id`, else `validation` with
  `field = "parentFolderId"`; unknown collection → `not_found`.
  `update_folder(id, name)`, `delete_folder(id)` (cascade).
- `get_request(id)`, `delete_request(id)`.
- `save_request(input)`:
  - `id` missing → create in `collectionId` / `folderId`, placed last.
  - `id` given → update name and draft. The existing location must equal
    `collectionId` / `folderId`, else `validation` with
    `field = "folderId"` (or `collectionId`): moving is `item_move`'s job.
  - `folderId` must belong to `collectionId`, else `validation`
    (`field = "folderId"`).
- Duplicates (one transaction each), name of the copied top item gets
  `" Copy"` appended, children keep their names, all copies get new ids and
  fresh timestamps:
  - `duplicate_request(id)` → placed directly after the original (later
    siblings shift by one).
  - `duplicate_folder(id)` → deep copy of all sub-folders and requests,
    placed directly after the original; returns the copied `FolderNode`.
  - `duplicate_collection(id)` → deep copy, placed directly after the
    original collection; returns the copied `CollectionTree`.
- `move_item(input)`, one transaction:
  - target folder (if any) must exist and belong to `targetCollectionId`,
    else `validation` with `field = "targetFolderId"`; unknown target
    collection or item → `not_found`;
  - a folder may not move into itself or one of its descendants →
    `validation` with `field = "targetFolderId"`;
  - the item is removed from its old list and inserted at `index` in the
    target list (index larger than the list → placed last); both lists are
    renumbered 0, 1, 2, …; moving within the same list reorders it;
  - moving a folder to another collection updates `collection_id` of the
    folder, all its descendant folders, and their requests.

### Commands

`commands/collections.rs`, argument names as in the contract (camelCase via
Tauri): `collection_list`, `collection_create { name, description? }`,
`collection_update { id, name, description? }`, `collection_delete { id }`,
`folder_create { collectionId, parentFolderId?, name }`,
`folder_update { id, name }`, `folder_delete { id }`, `request_get { id }`,
`request_save { input }` (the `SaveRequestInput` object: `{ id?, collectionId, folderId?, name, draft }`),
`request_delete { id }`, `request_duplicate { id }`, `folder_duplicate { id }`,
`collection_duplicate { id }`, `item_move { input }` (`MoveItemInput`).

The two object arguments are wrapped (`input`) so serde validates them with
`deny_unknown_fields`, as `http_execute` does; the contract notes will say
so.

### Frontend

`src/lib/ipc/schemas/collection.ts`: `CollectionSchema`, `FolderSchema`,
`SavedRequestSchema` (reuses `RequestDraftSchema`), `RequestSummarySchema`,
recursive `FolderNodeSchema` (`z.lazy`), `CollectionTreeSchema`, list
schema; `z.strictObject` throughout.

`src/lib/ipc/commands/collections.ts`: one wrapper per command
(`listCollections`, `createCollection`, `updateCollection`,
`deleteCollection`, `createFolder`, `updateFolder`, `deleteFolder`,
`getSavedRequest`, `saveRequest`, `deleteSavedRequest`, `duplicateRequest`,
`duplicateFolder`, `duplicateCollection`, `moveItem`).

`src/features/collections/store.ts` (Zustand):
- State: `collections: CollectionTree[]`, `status`, `saving`, `error`.
- `load()` fetches the tree. Every mutation calls its command, then
  reloads the tree (simple and always consistent; trees are small) and
  returns the result (`null` / `false` on failure). Failures keep the
  current tree and set `error`.
- Not called from the app shell yet.

### Contract fixtures

`collection_tree.json` (a collection with a description, a nested folder
two levels deep, requests at root and in folders, and an empty collection)
and `saved_request.json` (a saved request at root and one in a folder, with
non-empty drafts).

## Files expected to change

- `src-tauri/src/models/collection.rs` (create), `models/mod.rs`
- `src-tauri/src/db/collections.rs` (create), `db/mod.rs`
- `src-tauri/src/commands/collections.rs` (create), `commands/mod.rs`,
  `src-tauri/src/lib.rs`
- `src-tauri/tests/ipc_fixtures.rs`, `fixtures/ipc/collection_tree.json`,
  `fixtures/ipc/saved_request.json` (create, generated)
- `src/lib/ipc/schemas/collection.ts` (+ test),
  `src/lib/ipc/commands/collections.ts` (+ test),
  `src/lib/ipc/contract.test.ts`
- `src/features/collections/store.ts` (+ test),
  `src/features/collections/.gitkeep` (delete, if present)
- `docs/architecture/ipc-contracts.md`, `docs/architecture/folder-structure.md`,
  `docs/tasks/0008-collections.md`; status of `0006` and `0007` set to Done

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies.
- Must not change: accepted ADRs, migrations, existing IPC shapes and
  fixtures, `AppError` shape.
- Multi-row changes (duplicates, moves, renumbering) are single
  transactions; a failure changes nothing.
- Never log names, URLs, drafts, or auth.

## Acceptance criteria

- [x] Tests cover:
  - create, rename, delete of each kind; names trimmed, empty name rejected;
    description `NULL` handling; new items placed last;
  - tree: nesting, order of folders and requests, empty collections;
  - `request_save` create and update round trip (full draft through
    `request_get`); location mismatch and foreign `folderId` rejected;
  - delete cascades (collection → folders → requests) and history rows keep
    existing with `request_id = NULL`;
  - duplicates: new ids, " Copy" only on the top item, deep copy contents
    equal, placed right after the original, original untouched;
  - move: reorder within a list, move into another folder, to the root, to
    another collection (descendants' `collection_id` updated), index clamp,
    into itself or a descendant rejected with nothing changed, renumbering
    of both lists;
  - corrupt draft column → `database` error;
  - Vitest: schemas (recursive tree, strict), wrappers (names and args),
    store load, a mutation that reloads, error paths; fixtures parse.
- [x] `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
      `cargo test` pass; `pnpm typecheck && pnpm lint && pnpm test` pass.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- Moves and deep copies are one transaction each.
- Folders and requests are separate sibling lists; `index` is within the
  moved kind's list.
- `request_save` never moves a request.

## Implementation notes

- `FolderNode` and `CollectionTree` write the folder and collection fields
  out instead of using `#[serde(flatten)]`, which does not work with
  `deny_unknown_fields`; `FolderNode::new` / `CollectionTree::new` build
  them from the plain rows.
- The tree is built from three queries (collections, folders, request
  summaries) grouped by parent in Rust; draft columns are not read, so a
  corrupt draft only fails `request_get`.
- Copies use `INSERT … SELECT` so drafts are copied without being parsed;
  deep copies and subtree moves walk the tree with a stack, not recursion.
- `db::collections` tests live in `db/collections_tests.rs`.
- The store returns the stored result even when the reload after it fails
  (the error is set and the tree is stale until the next load).

