# 0002. Database schema and migrations

- Status: In review
- Assigned agent: senior-implementer (SQLx, migrations, Rust DB tests)
- Related ADRs: 0002, 0008, 0009, 0011
- Related docs: `docs/architecture/database-schema.md`,
  `docs/architecture/folder-structure.md`

## Goal

Create the first real migration so that `banqeer.db` contains every MVP table,
index, and constraint from `database-schema.md`, and prove with tests on
in-memory SQLite that the constraints behave as designed (cascades, SET NULL,
CHECKs, uniqueness, one active environment). This is the foundation for the
per-domain `db::*` modules in later tasks.

## Scope

In scope:
- One migration `src-tauri/migrations/0001_initial_schema.sql` creating the
  eight tables from `database-schema.md`: `collections`, `folders`,
  `requests`, `environments`, `environment_variables`, `history_entries`,
  `tab_session`, `app_settings`, with their indexes.
- A test-only helper in `db/mod.rs` that opens an in-memory database with the
  same pragmas (foreign keys on) and runs the real migrations, for this task
  and every later DB task.
- Schema tests (`#[cfg(test)]`) using plain SQL inserts and deletes.
- Remove `src-tauri/migrations/.gitkeep` (the folder is no longer empty).
- Doc updates: `database-schema.md` points to the migration file;
  `folder-structure.md` bootstrap note about the empty `migrations/` folder is
  updated.

Out of scope:
- `db::collections`, `db::environments`, `db::history`, `db::tabs`,
  `db::settings` query modules, `models/*` structs, IPC commands, and any
  frontend code. They come with the feature tasks that use them.
- Move/reorder logic, history pruning (500 entries), JSON shape validation:
  these are Rust logic, not schema, and belong to the domain modules.
- Seeding data or settings defaults (the schema doc says defaults are not
  seeded).
- Credential store (Version 2).

## Specification

General:
- Follow `database-schema.md` exactly for table names, column names, types,
  nullability, defaults, foreign keys, and `ON DELETE` actions.
- Plain `CREATE TABLE` / `CREATE INDEX` statements, no `IF NOT EXISTS`
  (SQLx tracks applied migrations; a duplicate run must fail loudly).
- Boolean columns (`is_active`, `is_secret`, `enabled`,
  `response_body_truncated`) get `CHECK (col IN (0, 1))`. This enforces the
  "Booleans: INTEGER 0/1" convention from the schema doc; it adds no new
  behavior.
- `requests.method`: `CHECK (method IN ('GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'))`.
- `history_entries.method` has no CHECK (snapshot data, documented as "for the
  list view" only).
- Timestamps, ids, and JSON columns are `TEXT`; their format is the Rust
  layer's job (UUID v7, ISO-8601 UTC, serde-validated JSON).

Indexes (names fixed so later migrations can refer to them):
- `folders_tree_idx` on `folders(collection_id, parent_folder_id, sort_order)`
- `requests_tree_idx` on `requests(collection_id, folder_id, sort_order)`
- `environments_one_active` — `UNIQUE` on `environments(is_active) WHERE is_active = 1`
- `history_entries_created_at_idx` on `history_entries(created_at DESC)`
- `history_entries_request_id_idx` on `history_entries(request_id)`
- Uniqueness from the doc: `environments.name UNIQUE`,
  `UNIQUE(environment_id, key)` on `environment_variables`.

Test helper (`db/mod.rs`, `#[cfg(test)]`):
- `pub(crate) async fn test_pool() -> SqlitePool`: `sqlite::memory:` with
  `foreign_keys(true)`, `max_connections(1)` (each in-memory connection is a
  separate database), then `migrate()`.

## Files expected to change

- `src-tauri/migrations/0001_initial_schema.sql` (create)
- `src-tauri/migrations/.gitkeep` (delete)
- `src-tauri/src/db/mod.rs` (modify: test helper, schema tests module)
- `src-tauri/src/db/schema_tests.rs` (create, `#[cfg(test)]` only)
- `docs/architecture/database-schema.md` (modify: status line, migration
  reference)
- `docs/architecture/folder-structure.md` (modify: bootstrap note on
  `migrations/`)
- `docs/tasks/0002-database-schema-migrations.md` (modify: status)

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies (SQLx, tokio, uuid, tempfile are already present).
- Must not change: accepted ADRs, IPC contracts, frontend code, the schema
  design in `database-schema.md` (only the status/reference lines).
- Migrations are append-only: once this task is merged, `0001_initial_schema.sql`
  is never edited again.

## Acceptance criteria

- [ ] App starts (`pnpm tauri dev`) and creates all eight tables in a fresh
      `banqeer.db`; `_sqlx_migrations` has exactly one successful row.
- [ ] Starting the app a second time does not re-run or fail the migration.
- [ ] Tests cover:
  - all eight tables and the five named indexes exist;
  - deleting a collection deletes its folders, nested folders, and requests;
  - deleting a folder deletes its subfolders and their requests;
  - deleting a request sets `history_entries.request_id` and
    `tab_session.request_id` to NULL (rows remain);
  - deleting an environment deletes its variables and sets
    `history_entries.environment_id` to NULL;
  - a second `is_active = 1` environment is rejected; many `is_active = 0`
    are allowed;
  - duplicate environment name and duplicate variable key in one environment
    are rejected; the same key in two environments is allowed;
  - an invalid `requests.method` and a boolean value of 2 are rejected;
  - inserting a request with a non-existent `collection_id` is rejected
    (foreign keys are on).
- [ ] Existing tests (`open_creates_file_with_wal_and_foreign_keys`,
      `open_is_idempotent`, `AppState` startup) still pass.
- [ ] `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test` pass;
      `pnpm typecheck && pnpm lint && pnpm test` still pass.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
pnpm tauri dev     # manual: check tables with sqlite3 on the app data banqeer.db
```

## Notes for the reviewer

- Compare the migration column by column with `database-schema.md`
  (especially `ON DELETE CASCADE` vs `SET NULL`).
- Check the partial unique index syntax and that it really rejects a second
  active environment.
- The boolean CHECKs are the only addition beyond the doc's tables; confirm
  they match the doc's 0/1 convention.
- After merge, this migration file is frozen.
