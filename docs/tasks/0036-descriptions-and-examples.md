# 0036. Descriptions and the Docs tab (migration 0002)

- Status: In review
- Assigned agent: senior-implementer (schema, IPC, UI)
- Related ADRs: 0009, 0015, 0020
- Related docs: `docs/architecture/database-schema.md`,
  `docs/architecture/ipc-contracts.md`

## Goal

Add migration `0002` (descriptions and the examples table) and let users
write markdown descriptions for requests (Docs tab), folders, and
collections (dialog from the tree menu).

## Scope

In scope:
- `0002_descriptions_and_examples.sql` (both changes of ADR-0020; the
  examples table is used in task 0037).
- `RequestDraft.description`; folder and collection description in their
  commands; Zod schemas.
- Docs tab (Write / Preview) and the "Edit description" dialog.
- Dependencies `react-markdown`, `remark-gfm`, `@codemirror/lang-markdown`
  (after approval).
- Docs; `0035` set to Done.

Out of scope:
- Example responses (task 0037); file format v2 and imports (task 0038).

## Acceptance criteria

- [x] Migration test: a database created by v1.1 (`0001` only) with data
      upgrades to `0002` and keeps every collection, folder, request, and
      history entry.
- [x] Rust tests: descriptions saved, normalized (trimmed, empty → `null`,
      64 KiB limit), and returned; duplicates copy them.
- [x] Frontend tests: Docs tab editing marks the tab dirty and saves with
      the request; preview renders markdown and no raw HTML; the dialog
      saves folder and collection descriptions.
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [ ] Manual check (user): describe a request, a folder, and a collection;
      restart; everything is kept.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Implementation notes

- `RequestDraft.description` is `#[serde(default, skip_serializing_if =
  "Option::is_none")]`: drafts without one keep their v1.1 JSON shape
  (history snapshots, tab sessions, collection files). The frontend sets it
  to `undefined` when emptied; `jsonEqual` now treats `undefined` as absent,
  like JSON, so clearing a description is not a change.
- Saving normalizes (trim, blank → `NULL`) and refuses over 64 KiB
  (`validation`, field `draft.description`, or `description` for folders and
  collections). Duplicating a request or folder copies its description.
- `folder_set_description` is separate from `folder_update`, so renaming
  never touches the description.
- The Docs tab opens in Preview when the request has a description, else in
  Write; the mode is remembered per tab in memory. The editor always wraps
  lines. Preview links never navigate (the address shows in a tooltip) and
  images show their alt text, so nothing is loaded from the network.
- "Edit description…" is on collection and folder menus; requests use the
  Docs tab.
- The upgrade test builds a database with only `0001` through sqlx's own
  migrator, adds rows, then opens it normally.
- Going back to an older version (user request, 2026-12-20): the migrator
  ignores applied migrations it does not know (`set_ignore_missing`), so
  v1.2.0 and later still start on a database a newer version migrated
  (migrations stay additive). v1.1.0 and older cannot get this.
- Development builds (debug) keep their data and cache in
  `<identifier>.dev` (`app_dirs.rs`), so `pnpm tauri dev` never migrates the
  database of an installed banqeer; `pnpm db:fresh` targets that folder.
  (During this task a dev build had applied `0002` to the installed app's
  database; it was backed up and reverted to the v1.1 schema.)
