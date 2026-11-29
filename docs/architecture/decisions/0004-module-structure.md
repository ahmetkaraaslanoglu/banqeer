# 0004. Module structure and layering

- Status: Accepted
- Date: 2026-11-27

## Context

Banqeer has two codebases (TypeScript webview, Rust core) joined by IPC. The
project must stay easy to maintain for one developer and readable as an
open-source portfolio project. HTTP execution and database access must stay
out of React components.

## Decision

- **Frontend: feature-first.** `src/features/<feature>/` holds components,
  hooks, and a Zustand store. Shared UI in `src/components/`, shared logic in
  `src/lib/`.
- **All IPC in `src/lib/ipc/`.** One typed function per command, each
  validating results and errors with Zod. Components never call `invoke`.
- **Side effects in store actions.** Send, cancel, save, delete, import are
  store actions; components render state and call actions.
- **Rust: thin commands over plain modules.** `commands/` deserializes and maps
  errors; `http/`, `variables`, `codecs/`, `db/` contain the logic as plain
  functions with explicit arguments (`&SqlitePool`, `&reqwest::Client`).
- **No repository traits, service interfaces, or DI containers.** A trait is
  introduced only when a second real implementation exists.
- **Single crate, single package.** No Cargo workspace or monorepo tooling.
- `AppState { db: SqlitePool, http: HttpState }` is the only shared state.

Layout: `docs/architecture/folder-structure.md`.

## Alternatives considered

- **Layered "clean architecture"** (domain / application / infrastructure
  crates, repository traits): testable, but triples the file count for an app
  whose logic is mostly "validate, call SQLite or reqwest, map". Rejected as
  over-engineering.
- **Type-first frontend folders** (`components/`, `hooks/`, `stores/` at the
  top level): simple at first, but related code spreads out as features grow.
- **Calling `invoke` from components:** less code, but scatters the contract
  and skips validation.
- **Cargo workspace with separate core crate:** useful if the core were reused
  (CLI, server). Not a goal; can be extracted later because domain modules
  already avoid Tauri types.

## Consequences

- Domain modules are unit-testable without Tauri; DB tests use in-memory
  SQLite instead of mocks.
- Without traits, HTTP tests need a real local server (`wiremock`, ADR-0011).
- Adding a feature means: a model, a db module (if stored), a command, an IPC
  wrapper + schema, and a feature folder. This is the expected path for
  contributors.
