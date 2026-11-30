# 0003. HTTP settings and shared HTTP client

- Status: In review
- Assigned agent: senior-implementer (cross-layer: SQLx, reqwest, Tauri state, IPC, Zod, Zustand)
- Related ADRs: 0004, 0005, 0006, 0009, 0011
- Related docs: `docs/architecture/system-overview.md` (sections 2, 10, "Startup"),
  `docs/architecture/database-schema.md#app_settings`,
  `docs/architecture/ipc-contracts.md#settings`,
  `docs/architecture/folder-structure.md`

## Goal

Complete the documented startup sequence ("open the database, run migrations,
load settings, build the HTTP client") by adding the global HTTP settings
(`http.timeoutMs`, `http.followRedirects`, `http.verifyTls`), their persistence
in `app_settings`, the `settings_get` / `settings_update` commands, and the one
shared `reqwest::Client` held in `AppState.http`. This is the smallest domain
with no dependency on other entities, and `http_execute` (a later task) needs
both the client and the timeout from it.

## Scope

In scope:
- `models/settings.rs`: `HttpSettings` (serde, camelCase) with defaults.
- `db/settings.rs`: read the three keys with fallback to defaults; write all
  three in one transaction.
- `http/client.rs`: build a `reqwest::Client` from `HttpSettings`.
- `state.rs`: `AppState { db, http: HttpState }`; `HttpState` holds the
  current settings and client behind `RwLock`s; startup loads settings and
  builds the client.
- `commands/settings.rs`: `settings_get`, `settings_update`; registered in
  `lib.rs`.
- Frontend: `lib/ipc/schemas/settings.ts`, `lib/ipc/commands/settings.ts`,
  `features/settings/store.ts` (Zustand) with tests.
- IPC contract fixture `fixtures/ipc/http_settings.json`.
- Doc updates (status and bootstrap notes only, see "Files expected to change").

Out of scope:
- Settings screen UI and the TLS warning banner (they need the app layout and
  navigation, which come with a UI task). The store exposes what they need.
- `http_execute`, `http_cancel`, request building, per-request timeout
  application (the timeout is only stored and exposed here).
- `tlsVerificationDisabled` in `HttpResponse` (comes with `http_execute`).
- Proxy UI, cookie jar (out of MVP).

## Specification

### Rust

`models/settings.rs`
- `HttpSettings { timeout_ms: u64, follow_redirects: bool, verify_tls: bool }`,
  `Serialize + Deserialize`, `rename_all = "camelCase"`,
  `deny_unknown_fields`.
- `Default`: `{ timeout_ms: 0, follow_redirects: true, verify_tls: true }`.
- `validate()`: `timeout_ms <= 9_007_199_254_740_991` (JS safe integer, so the
  value round-trips through the webview); otherwise
  `AppError::validation("timeoutMs", ...)`. No other upper bound.
- Constants for the keys: `http.timeoutMs`, `http.followRedirects`,
  `http.verifyTls`.

`db/settings.rs`
- `pub async fn get_http(pool: &SqlitePool) -> Result<HttpSettings, AppError>`:
  `SELECT key, value_json FROM app_settings WHERE key IN (...)`. A missing key
  uses the default. A value whose JSON does not parse into the expected type
  (e.g. `"abc"` for a boolean) also uses the default and logs a warning with
  the key name only. Unknown keys are ignored.
- `pub async fn update_http(pool: &SqlitePool, settings: &HttpSettings) -> Result<(), AppError>`:
  one transaction, `INSERT ... ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`
  for all three keys. `value_json` is the serde JSON of the value
  (`0`, `true`, `false`).
- Defaults are not seeded on startup (schema doc).

`http/client.rs`
- `pub fn build_client(settings: &HttpSettings) -> Result<reqwest::Client, AppError>`:
  - `connect_timeout(30 s)` (fixed, ADR-0006);
  - redirect policy `limited(10)` when `follow_redirects`, otherwise `none()`;
  - `tls_danger_accept_invalid_certs(!verify_tls)` (reqwest 0.13 name; use the
    equivalent if the installed version names it differently, and note it);
  - `user_agent("Banqeer/<CARGO_PKG_VERSION>")`;
  - no cookie store, no total timeout on the client (applied per request
    later).
  - Build failure → `AppError::internal("Could not create the HTTP client.")`
    (source text not forwarded).
- `pub const CONNECT_TIMEOUT`, `pub const MAX_REDIRECTS: usize = 10`.

`state.rs`
- `pub struct HttpState` holds the current settings and client together behind
  one `std::sync::RwLock` (so readers always see a matching pair; readers clone
  the `Client`, which is cheap, and release the lock before any `.await`).
- Methods: `new(settings)`, `settings()`, `client()`, `prepare(&new)` (builds
  a client only when `follow_redirects` or `verify_tls` changed, otherwise
  `None`; changes nothing) and `commit(new, client)` (swaps). All return
  `Result<_, AppError>`; a poisoned lock maps to `AppError::internal`.
- `AppState::update_http_settings(new)` runs the update sequence below under
  a `tokio::sync::Mutex` so two concurrent updates cannot interleave.
  `AppState::from_pool(db)` loads settings and builds `HttpState` (used by
  `initialize` and by tests).
- `AppState::initialize`: after migrations, `db::settings::get_http` →
  `HttpState::new`. When `verify_tls` is `false`, log a warning
  ("TLS certificate verification is disabled") at startup.

`commands/settings.rs`
- `settings_get(state) -> Result<HttpSettings, AppError>`: returns
  `state.http.settings()` (the in-memory copy, which always equals what was
  last persisted).
- `settings_update(state, settings: HttpSettings) -> Result<HttpSettings, AppError>`
  calls `AppState::update_http_settings`:
  1. `settings.validate()`;
  2. build the new client if needed (fails before anything is written);
  3. `db::settings::update_http`;
  4. swap settings and client in `HttpState`;
  5. return the stored settings.
  If step 3 fails, memory is unchanged. Executions already in flight keep the
  client they cloned (contract: "finish with the old client").
- The command takes the whole `HttpSettings` as its argument named `settings`
  (frontend calls `invoke("settings_update", { settings })`).

### Frontend

`lib/ipc/schemas/settings.ts`
- `HttpSettingsSchema = z.strictObject({ timeoutMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), followRedirects: z.boolean(), verifyTls: z.boolean() })`,
  `type HttpSettings = z.infer<...>`.

`lib/ipc/commands/settings.ts`
- `getSettings(): Promise<HttpSettings>` → `settings_get`.
- `updateSettings(settings: HttpSettings): Promise<HttpSettings>` →
  `settings_update` with `{ settings }`.

`features/settings/store.ts` (Zustand)
- State: `settings: HttpSettings | null`, `status: "idle" | "loading" | "ready" | "error"`,
  `error: AppError | null`, `saving: boolean`.
- Actions: `load()`, `update(next: HttpSettings)` (on success replaces
  `settings` with the returned value; on failure keeps the old settings and
  sets `error`).
- Selector `selectTlsVerificationDisabled(state)` → `settings?.verifyTls === false`
  (for the later banner).
- Not called from the app shell yet (no settings UI in this task).

### Contract fixture

`src-tauri/tests/ipc_fixtures.rs` writes `fixtures/ipc/http_settings.json`
as an array: the default value and `{ timeoutMs: 30000, followRedirects: false, verifyTls: false }`.
`contract.test.ts` parses it with `z.array(HttpSettingsSchema)`.

## Files expected to change

- `src-tauri/src/models/settings.rs` (create)
- `src-tauri/src/models/mod.rs` (modify)
- `src-tauri/src/db/settings.rs` (create)
- `src-tauri/src/db/mod.rs` (modify: `pub mod settings;`)
- `src-tauri/src/http/client.rs` (create)
- `src-tauri/src/http/mod.rs` (modify: module doc, `pub mod client;`)
- `src-tauri/src/state.rs` (modify)
- `src-tauri/src/commands/settings.rs` (create)
- `src-tauri/src/commands/mod.rs` (modify)
- `src-tauri/src/lib.rs` (modify: register commands)
- `src-tauri/tests/ipc_fixtures.rs` (modify)
- `fixtures/ipc/http_settings.json` (create, generated)
- `src/lib/ipc/schemas/settings.ts` (create)
- `src/lib/ipc/commands/settings.ts` (create)
- `src/lib/ipc/commands/settings.test.ts` (create)
- `src/lib/ipc/schemas/settings.test.ts` (create)
- `src/lib/ipc/contract.test.ts` (modify)
- `src/features/settings/store.ts` (create)
- `src/features/settings/store.test.ts` (create)
- `src/features/settings/.gitkeep` (delete)
- `docs/architecture/ipc-contracts.md` (modify: settings section notes the
  argument name, file locations, and fixture, as was done for `app_info`)
- `docs/architecture/folder-structure.md` (modify: bootstrap notes about
  `http/`)
- `docs/tasks/0003-http-settings-client.md` (this file: status)

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies (reqwest, sqlx, serde, zustand, zod are present).
- Must not change: accepted ADRs, `0001_initial_schema.sql`, existing IPC
  contracts, `AppError` shape.
- Logs never contain setting values other than the TLS-off warning text.

## Acceptance criteria

- [ ] Fresh database: `settings_get` returns the defaults; `app_settings`
      stays empty until the first `settings_update`.
- [ ] `settings_update` persists all three keys; a restart returns the saved
      values.
- [ ] Tests cover:
  - `HttpSettings` default, camelCase JSON round trip, unknown field rejected,
    `timeoutMs` above the JS safe integer rejected with `details.field = "timeoutMs"`;
  - `db::settings`: empty table → defaults; partial keys → saved + defaults;
    malformed JSON value → default for that key; update then get round trip;
    second update overwrites (still three rows);
  - `build_client` succeeds for all four combinations of redirects/TLS;
  - redirects (wiremock): with `follow_redirects = true` a 302 is followed;
    with `false` the 302 is returned as-is; more than 10 hops fails;
  - `HttpState::prepare` rebuilds only when redirect/TLS changes (observable via
    the redirect behavior or a rebuild counter in tests) and always updates
    the timeout;
  - `AppState::initialize` loads saved settings from an existing database;
  - Vitest: schema accepts valid / rejects negative, fractional, missing and
    extra fields; command wrappers pass the right command name and args
    (`invoke` mocked); store `load` and `update` success and error paths keep
    previous settings on failure; TLS selector;
  - contract fixture `http_settings.json` parses.
- [ ] `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test` pass;
      `pnpm typecheck && pnpm lint && pnpm test` pass.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- Locks: no `std::sync::RwLock` guard is held across an `.await`.
- `settings_update` order: validate → build client → persist → swap. A DB
  failure must not leave memory and disk out of sync.
- TLS-off path: confirm the reqwest builder method actually disables
  verification with the platform verifier backend (manual check against a
  self-signed endpoint is enough; record the result).
- No setting values or URLs in logs.
