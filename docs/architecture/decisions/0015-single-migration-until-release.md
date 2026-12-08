# 0015. One editable migration until the first release

- Status: Accepted (first release is v1.0.0, 2026-12-08, task 0029: `0001` is
  frozen; `released_migration_0001_is_frozen` in `db/schema_tests.rs` pins its
  checksum, and ADR-0009's append-only rule applies again)
- Date: 2026-12-05

## Context

ADR-0009 makes migrations append-only. Task 0020 followed that rule and
added a second migration that rebuilt `environments` to keep existing rows.
The app has not been released: the only databases are developers' local
ones, filled with throwaway data. The user decided (2026-12-05) that until
the first release, schema changes should not be written as incremental
migrations (`ALTER TABLE`, table rebuilds, data copies); the database is
recreated instead.

## Decision

- **Until the first release** (v1.0), `src-tauri/migrations/` holds one
  migration, `0001_initial_schema.sql`, and schema changes edit it in place.
  No `0002`, no data-preserving rebuilds.
- **Resetting:** `pnpm db:fresh` (`scripts/db-fresh.mjs`) deletes the local
  database files (`banqeer.db`, `-wal`, `-shm`) in the app data directory;
  the next start recreates the schema. After a schema change, an old local
  database fails sqlx's checksum check at startup ("Database migration
  failed") until it is reset.
- **No seed data** for now; the app starts empty.
- **After the first release** ADR-0009's append-only rule applies again:
  every schema change is a new migration that keeps user data.
- Schema tests (`db/schema_tests.rs`) cover `0001` as it stands.

## Alternatives considered

- **Append-only from the start (ADR-0009 as written):** keeps every local
  database, but costs migration and test work for data nobody needs yet.
- **Deleting the database automatically on a checksum mismatch:** no manual
  step, but the app would silently wipe data; ADR-0009 forbids it, and it
  would be dangerous after release.
- **A seed command (`db:seed`):** sample data after a reset; not needed now,
  can be added later.

## Consequences

- Amends ADR-0009's append-only rule until the first release, and the
  storage bullet of ADR-0014 (its tables live in `0001`).
- Before the first release, the release checklist must freeze `0001`
  (from then on it is never edited).
- Developers run `pnpm db:fresh` after pulling a schema change.
