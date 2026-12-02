# 0005. Environments

- Status: In review
- Assigned agent: senior-implementer (cross-layer: SQLx, IPC commands, Zod,
  Zustand)
- Related ADRs: 0004, 0005, 0007, 0008, 0009, 0011
- Related docs: `docs/architecture/ipc-contracts.md#environments`,
  `docs/architecture/database-schema.md#environments`,
  `docs/architecture/system-overview.md` (sections 3, 5, 12),
  `docs/tasks/0004-request-draft-variables.md`

## Goal

Add environments end to end below the UI: the `Environment` types, the
`db::environments` queries, the four `environment_*` commands, and a frontend
store. Also add the function that turns the enabled variables of an
environment into the `Variables` map from task 0004, which is step 1 of
`http_execute` ("load variables of environmentId") in the next task.

## Scope

In scope:
- `models/environment.rs`: `Environment`, `EnvironmentVariable` (serde, as in
  `ipc-contracts.md#shared-types`), input validation.
- `db/environments.rs`: list, save (create or update, replacing the variable
  set), delete, set active, and `load_variables` for resolution.
- `commands/environments.rs`: `environment_list`, `environment_save`,
  `environment_delete`, `environment_set_active`; registered in `lib.rs`.
- `variables.rs`: a public `is_valid_name` (the name rule already used by the
  scanner) so environment keys are checked with the same rule.
- `db/mod.rs`: a shared SQL expression for the current UTC timestamp.
- Frontend: `lib/ipc/schemas/environment.ts`,
  `lib/ipc/commands/environments.ts`, `features/environments/store.ts`
  (Zustand), with tests.
- IPC contract fixture `fixtures/ipc/environment.json`.
- Doc updates (contract notes and bootstrap notes only).

Out of scope:
- Environment manager UI, environment picker, secret masking UI, `{{var}}`
  highlighting in editors (UI tasks; the store exposes what they need).
- `http_execute` and loading variables during a send (next task; it calls
  `db::environments::load_variables`).
- Reordering environments (no command in the contract; new environments go
  last).
- Global or collection-level variables (ADR-0007: not in the MVP).
- OS credential store (ADR-0008: Version 2).

## Specification

### Rust: `models/environment.rs`

- `EnvironmentVariable { id: Option<String>, key: String, value: String, is_secret: bool, enabled: bool }`,
  camelCase, `deny_unknown_fields`. `id` is `null` for a new variable.
- `Environment { id: Option<String>, name: String, is_active: bool, variables: Vec<EnvironmentVariable> }`,
  camelCase, `deny_unknown_fields`. `id` is `null` for a new environment.
- Both carry the doc comment that values can be secrets and must never be
  logged (ADR-0008). No custom `Debug`.
- `Environment::validate(&self) -> Result<(), AppError>`:
  - `name.trim()` is not empty, else `validation` with `field = "name"`;
  - each variable key satisfies `variables::is_valid_name` (one or more
    `[A-Za-z0-9_.-]`, no surrounding whitespace), else `validation` with
    `field = "variables.<index>.key"`;
  - keys are unique within the environment (case-sensitive, like the DB
    `UNIQUE (environment_id, key)` and the resolver), else `validation` with
    `field = "variables.<index>.key"` for the second occurrence;
  - variable ids are unique within the input, else `validation` with
    `field = "variables.<index>.id"`.
  - Values are not checked (any string, including empty).
- Validation messages never contain keys or values.

### Rust: `db/environments.rs`

Timestamps use `db::NOW_SQL` =
`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` (ISO-8601 UTC with milliseconds,
`database-schema.md`). IDs are UUID v7 (`Uuid::now_v7()`).

- `list(pool) -> Vec<Environment>`: environments by `sort_order, id`, each
  with its variables by `sort_order`. Two queries (environments, then all
  variables), grouped in Rust.
- `get(pool_or_tx, id) -> Environment` (`not_found` if missing).
- `save(pool, env: &Environment) -> Environment`, one transaction:
  1. `env.validate()`.
  2. The stored name is `name.trim()`.
  3. If another environment has the same name → `conflict` with
     `field = "name"` (checked with a query in the transaction, not by
     parsing the SQLite error).
  4. `id = null` → insert with a new id, `is_active = 0`,
     `sort_order = max + 1` (0 when empty), `created_at = updated_at = now`.
     `id = Some` → `not_found` if it does not exist; otherwise update `name`
     and `updated_at`.
  5. Variable ids: a non-null id must belong to **this** environment's
     current variables, otherwise `validation` with
     `field = "variables.<index>.id"`. Null ids get a new id. Existing ids
     are kept, so the UI keeps stable row keys.
  6. Replace the variable set: delete all rows of this environment, insert
     the input rows with `sort_order` = their index.
  7. Return the stored environment (re-read in the transaction).
  - The input `isActive` is ignored: activation only changes through
    `set_active`. The returned value has the stored flag.
- `delete(pool, id)`: `not_found` if missing; variables go by `ON DELETE
  CASCADE`; history rows keep `environment_id = NULL` (schema). Deleting the
  active environment leaves no environment active.
- `set_active(pool, id: Option<&str>)`, one transaction: `None` clears the
  active flag. `Some(id)`: `not_found` if missing (nothing changed); else
  clear all, then set this one (the partial unique index holds at every
  step).
- `load_variables(pool, environment_id: Option<&str>) -> Variables`:
  `None` → `Variables::empty()`; `Some(id)` → `not_found` if the environment
  does not exist; otherwise the **enabled** variables as `(key, value)`
  pairs. Secret variables are included (the flag only affects display).
- No function logs names, keys, or values.

### Rust: `commands/environments.rs`

Thin handlers over `state.db` (contract argument names):
- `environment_list() -> Vec<Environment>`
- `environment_save(environment: Environment) -> Environment`
- `environment_delete(id: String) -> ()`
- `environment_set_active(id: Option<String>) -> ()`

Frontend calls: `invoke("environment_save", { environment })`,
`invoke("environment_delete", { id })`,
`invoke("environment_set_active", { id })` (`id` may be `null`).

### Frontend

`src/lib/ipc/schemas/environment.ts` (`z.strictObject`):
- `EnvironmentVariableSchema`, `EnvironmentSchema` with nullable `id`, and
  their `z.infer` types.
- `EnvironmentListSchema = z.array(EnvironmentSchema)`.

`src/lib/ipc/commands/environments.ts`:
- `listEnvironments()`, `saveEnvironment(environment)`,
  `deleteEnvironment(id)`, `setActiveEnvironment(id | null)`; `void`
  results are validated with `z.null()` (Tauri returns `null` for `()`).

`src/features/environments/store.ts` (Zustand):
- State: `environments: Environment[]`, `status: "idle" | "loading" | "ready" | "error"`,
  `saving: boolean`, `error: AppError | null`.
- Actions:
  - `load()`;
  - `save(environment)`: on success replaces the entry with the same id or
    appends a new one; returns the stored environment (or `null` on failure,
    with `error` set);
  - `remove(id)`: on success removes it from the list;
  - `setActive(id | null)`: on success sets `isActive` on exactly that entry
    (or none) locally, no reload;
  - every failure keeps the previous list and sets `error`.
- Selectors: `selectActiveEnvironment(state)` → the active entry or `null`;
  `selectActiveEnvironmentId(state)` → its id or `null` (what `http_execute`
  will send as `environmentId`).
- Not called from the app shell yet (no UI in this task).

### Contract fixture

`src-tauri/tests/ipc_fixtures.rs` writes `fixtures/ipc/environment.json`:
an array with an active environment that has variables (one secret, one
disabled), an inactive environment without variables, and an input-shaped
environment with `id: null` and a variable with `id: null`.
`contract.test.ts` parses it with `z.array(EnvironmentSchema)`.

## Files expected to change

- `src-tauri/src/models/environment.rs` (create)
- `src-tauri/src/models/mod.rs` (modify)
- `src-tauri/src/db/environments.rs` (create)
- `src-tauri/src/db/mod.rs` (modify: `pub mod environments;`, `NOW_SQL`)
- `src-tauri/src/variables.rs` (modify: public `is_valid_name`)
- `src-tauri/src/commands/environments.rs` (create)
- `src-tauri/src/commands/mod.rs` (modify)
- `src-tauri/src/lib.rs` (modify: register commands)
- `src-tauri/tests/ipc_fixtures.rs` (modify)
- `fixtures/ipc/environment.json` (create, generated)
- `src/lib/ipc/schemas/environment.ts` (create)
- `src/lib/ipc/schemas/environment.test.ts` (create)
- `src/lib/ipc/commands/environments.ts` (create)
- `src/lib/ipc/commands/environments.test.ts` (create)
- `src/lib/ipc/contract.test.ts` (modify)
- `src/features/environments/store.ts` (create)
- `src/features/environments/store.test.ts` (create)
- `src/features/environments/.gitkeep` (delete)
- `docs/architecture/ipc-contracts.md` (modify: environments section notes
  argument names, `isActive` ignored on save, error fields, file locations,
  fixture)
- `docs/architecture/folder-structure.md` (modify: bootstrap note)
- `docs/tasks/0005-environments.md` (this file: status)

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies (`uuid` with `v7`, `sqlx`, `serde`, `zod`, `zustand`
  are present; timestamps come from SQLite, no `chrono`/`time`).
- Must not change: accepted ADRs, `0001_initial_schema.sql`, the IPC shapes
  in `ipc-contracts.md`, existing fixtures, `AppError` shape.
- Logs and error messages never contain environment names, variable keys, or
  values.

## Acceptance criteria

- [ ] All four commands behave as specified and are registered.
- [ ] Tests cover:
  - serde: camelCase round trip, `id: null` accepted, unknown field
    rejected;
  - `validate`: empty/blank name, invalid key (empty, space, `{`, leading
    space), duplicate key, duplicate id, each with the documented
    `details.field`; empty value accepted;
  - `db::environments`: create returns ids, trimmed name, `isActive: false`,
    and variables in input order; second create gets the next `sort_order`
    and `list` order; update renames, keeps existing variable ids, assigns
    new ids, drops removed variables, and reorders; input `isActive` ignored;
    duplicate name on create and on rename → `conflict` (`field = "name"`),
    renaming to its own name is allowed; update of unknown id → `not_found`;
    variable id from another environment → `validation`; failed save leaves
    the database unchanged; delete cascades variables and nulls
    `history_entries.environment_id`; delete unknown → `not_found`;
    `set_active` switches, clears with `None`, unknown id → `not_found` with
    the previous active environment kept; deleting the active environment
    leaves none active; `load_variables` returns only enabled variables
    (secret ones included), `None` → empty, unknown → `not_found`;
  - `is_valid_name` matches the resolver (a valid key resolves, an invalid
    one would never be referenced);
  - Vitest: schemas accept fixtures-like values and reject extra fields and
    wrong types; command wrappers pass the right names and args; store
    `load`/`save` (insert and replace)/`remove`/`setActive` success and
    failure paths keep the previous list on failure; selectors;
  - contract fixture `environment.json` parses.
- [ ] `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
      `cargo test` pass; `pnpm typecheck && pnpm lint && pnpm test` pass.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- `save` is one transaction: validation, the name conflict check, the
  variable id ownership check, and the replace must all happen inside it, so
  a failure writes nothing.
- `set_active` must never violate `environments_one_active` mid-transaction
  (clear first, then set).
- No log line or error message includes names, keys, or values.
- The key rule must be the same function the resolver uses, not a copy.

## Implementation notes

- SQLx 0.9 only accepts `&'static str` queries without an audit wrapper, so
  the timestamp expression is a `now_sql!()` macro joined with `concat!`;
  `db::NOW_SQL` is the same text as a constant.
- Outputs are parsed with `StoredEnvironmentSchema` (`EnvironmentSchema` with
  a required `id`), so the store's list type never has `null` ids. The input
  type stays `Environment` with a nullable `id`.
- Store actions return a result (`save` → stored environment or `null`,
  `remove`/`setActive` → `boolean`) so a later form can react without
  reading `error`.
