# 0011. Testing strategy

- Status: Accepted
- Date: 2026-11-27

## Context

New behavior ships with tests (CLAUDE.md). The test setup must be cheap to run
locally and in CI and must not require a running Tauri window.

## Decision

| Layer | Tooling | Covers |
| --- | --- | --- |
| Rust unit | `cargo test` | Variable resolution, auth application, URL/query encoding, response classification and preview, cURL and collection codecs, error mapping |
| Rust DB | `cargo test`, in-memory SQLite + real migrations | Every `db::*` function, cascades, move/duplicate, active environment, history pruning |
| Rust HTTP | `cargo test` + `wiremock` (dev) | Status/headers, duplicate headers, redirects on/off, timeout, cancel, binary detection, multipart/binary bodies, body store, save to file (`tempfile`) |
| Rust body store | `cargo test` + `wiremock` + `tempfile` | **100 MB limit:** reading stops as soon as the limit is crossed (the rest is not downloaded), the partial temporary file is deleted, and `network/bodyTooLarge` is returned. Also: cancelled and failed executions delete their partial file, the 50-file / 1 GB budget deletes oldest files first, startup cleanup empties `responses/`, preview buffer never exceeds 2 MB, save copies the full file |
| IPC contract | Rust writes `fixtures/ipc/*.json`, Vitest parses with Zod | Serde ↔ Zod drift |
| Frontend unit | Vitest | Stores (send/cancel/stale results, dirty detection, tab session), `lib/ipc` validation, URL ↔ params sync, variable highlighting tokenizer |
| Frontend components | Vitest + React Testing Library + jsdom | Request editor, response viewer (TLS warning, Show in Folder visibility), auth header display |
| Manual | Smoke checklist per release | Startup, send/cancel, save/reveal file on macOS, Windows, Linux |

- IPC is mocked at the `lib/ipc` boundary in frontend tests, never deeper.
- No automated end-to-end tests in the MVP.
- Tests do not hit the public internet.

## Alternatives considered

- **WebDriver E2E (`tauri-driver`):** real coverage, but no macOS support and
  significant CI setup. Revisit after the MVP.
- **Mocking reqwest behind a trait:** avoids a mock server but needs a trait
  only for tests (ADR-0004) and tests less of the real stack.
- **Playwright against the Vite dev server:** cannot exercise Rust commands.

## Consequences

- Rust carries most of the behavior and most of the tests.
- Platform-specific behavior (reveal in folder, dialogs, TLS roots) is
  verified manually.
