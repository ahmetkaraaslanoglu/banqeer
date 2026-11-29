# 0005. Hand-written IPC contracts with fixture tests

- Status: Accepted
- Date: 2026-11-27

## Context

Every IPC payload is typed with serde in Rust and validated with Zod in the
frontend (CLAUDE.md). Types defined twice can drift. Open question Q2 asked
whether to generate TypeScript from Rust.

## Decision

- IPC types are **hand-written** in both languages: serde structs in
  `src-tauri/src/models/`, Zod schemas in `src/lib/ipc/schemas/` with TS types
  from `z.infer`.
- **Fixture contract tests** catch drift: Rust tests serialize representative
  values (all union variants, all error codes) to `fixtures/ipc/*.json`;
  Vitest parses each with its Zod schema. Fixtures are committed.
- `docs/architecture/ipc-contracts.md` is the reference; changing a command
  updates it in the same change.
- Conventions: `snake_case` command names with a domain prefix, `camelCase`
  fields, tagged unions, `Result<T, AppError>`.
- No Tauri events in the MVP.

## Alternatives considered

- **`tauri-specta`:** generates TS bindings from Rust and removes drift, but
  adds a dependency on a pre-1.0 project tied to Tauri versions, generates
  types (not Zod schemas, so runtime validation would still be hand-written),
  and adds a generation step. Rejected by the user for the MVP.
- **`ts-rs` / `typeshare`:** same trade-off (types only, extra build step).
- **Zod-only, no Rust-side validation:** unsafe; Rust must reject bad input.

## Consequences

- About 30 commands means two copies of the types to keep in step. The fixture
  tests make drift a test failure instead of a runtime bug.
- Contract changes are visible in review as fixture diffs.
- Generation can be adopted later by a superseding ADR without changing the
  command design.
