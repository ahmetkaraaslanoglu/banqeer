# 0009. Local persistence details

- Status: Accepted (append-only rule amended by 0015 until the first release; history limit amended by 0016)
- Date: 2026-11-27

## Context

ADR-0002 makes SQLite the only store. Open questions Q6 (SQLx query checking),
Q11 (ids), and Q12 (tab session storage) need answers.

## Decision

- One `banqeer.db` in the OS app-data directory; WAL, foreign keys on,
  busy timeout 5 s; one `SqlitePool`.
- Migrations embedded with `sqlx::migrate!()`, run at startup, append-only.
  A failed migration shows a blocking error; the database is never deleted
  automatically.
- **Runtime-checked queries** (`sqlx::query_as` + `FromRow`), covered by
  tests on in-memory SQLite with the real migrations.
- **UUID v7** ids generated in Rust.
- Request parts and tab drafts stored as **JSON text columns**; no per-value
  schema version.
- Tab session, settings, and history live in the same database.
- History keeps the newest 500 entries and text bodies up to 1 MB.

Full schema: `docs/architecture/database-schema.md`.

## Alternatives considered

- **Compile-time `query!` macros:** catch SQL errors at build time, but need a
  `DATABASE_URL` or committed `sqlx prepare` data and an extra step for every
  query change, which is friction for contributors. Tests cover the same risk.
- **Normalized tables for headers and params:** more joins and code, no MVP
  query needs them.
- **UUID v4 / ULID / integer ids:** v4 is not time-ordered; ULID is equivalent
  to v7 but less standard; integer ids make export/import merging harder.
- **Tab session in a JSON file:** simple, but a second storage mechanism and
  separate write-safety handling.

## Consequences

- SQL errors surface in tests, not at compile time; DB modules must have
  tests.
- JSON column shape changes need a data migration.
