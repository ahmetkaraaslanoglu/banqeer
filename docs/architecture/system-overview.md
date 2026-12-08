# System Overview

Status: **Accepted** (2026-11-27). Technology choices: ADR-0001. The structure
and behavior described here are recorded in ADRs 0004–0012.

## Context

banqeer is a single-user desktop application. There is no server component.
The only network traffic is the HTTP requests the user explicitly sends.

```
┌─────────────────────────── banqeer (Tauri 2 app) ───────────────────────────┐
│                                                                             │
│  Webview (React + TypeScript)              Native core (Rust)               │
│  ┌──────────────────────────────┐          ┌──────────────────────────────┐ │
│  │ UI: shadcn/ui + Tailwind     │          │ commands/ (thin IPC layer)   │ │
│  │ Editors: CodeMirror 6        │  invoke  │                              │ │
│  │ Feature stores (Zustand)     │ ───────► │ http/      execute, cancel,  │ │
│  │ lib/ipc: typed wrappers +    │          │            auth, response    │ │
│  │          Zod validation      │ ◄─────── │ variables  {{name}} resolver │ │
│  └──────────────────────────────┘  result  │ codecs/    cURL, collection  │ │
│                                            │ db/        SQLx queries      │ │
│                                            │ AppState   pool, client,     │ │
│                                            │            executions        │ │
│                                            └──────────────┬───────────────┘ │
└───────────────────────────────────────────────────────────┼─────────────────┘
                                                            │
                                     SQLite file in the OS app-data directory
```

## Design principles

- **Two layers, clear ownership.** The webview owns presentation and editing
  state. Rust owns everything with side effects: network, filesystem,
  database, OS integration.
- **Few layers.** Rust: thin `commands/` call plain domain modules
  (`http`, `variables`, `codecs`, `db`). No repository traits, service
  interfaces, or dependency-injection containers (ADR-0004).
- **One source of truth per concern.** Variable resolution, auth application,
  and cURL export all happen in Rust, so "Send" and "Copy as cURL" agree.
- **Design for the MVP.** Extension points are noted, not built.

## 1. Frontend organization

Feature-first (see `folder-structure.md`). Each feature owns its components,
hooks, and Zustand store. Rules:

- Components never call `invoke` directly. All IPC goes through `src/lib/ipc/`,
  which validates every result and error with Zod.
- Side-effecting actions (send, save, delete, import) are store actions, not
  component code. Components call store actions and render store state.
- Stores:
  - `tabs`: open tabs, each with its draft, saved snapshot (for dirty
    detection), execution state (`idle | sending | done | error`), current
    `executionId`, last response, and the saved-file state of that response.
  - `collections`: the collection tree cache, refreshed after mutations.
  - `environments`: environments, variables, active environment id.
  - `history`: paged list of history summaries.
  - `settings`: HTTP settings (timeout, redirects, TLS verification).
- The tab session is persisted with `tabs_save`, debounced (about 500 ms)
  after changes.

## 2. Rust backend organization

- `commands/`: one module per domain. A command deserializes input, calls a
  domain function, and maps the result to `Result<T, AppError>`. No business
  logic.
- `http/`: request building, auth application, execution, cancellation
  registry, response processing, disk-backed response body store.
- `variables.rs`: `{{name}}` resolution.
- `codecs/`: cURL import/export and banqeer collection JSON.
- `db/`: connection setup, migrations, and one module of plain async query
  functions per table group.
- `state.rs`: `AppState { db: SqlitePool, http: HttpState }`, registered with
  Tauri's `manage()`.
- `error.rs`: `AppError`, serialized across IPC.

Domain functions take what they need as arguments (`&SqlitePool`,
`&reqwest::Client`) so they are testable without a running Tauri app.

## 3. HTTP request lifecycle

```
Tab store            lib/ipc            commands::http       http::execute
   │ send(tabId)        │                     │                    │
   │ executionId=uuid   │                     │                    │
   │ state=sending ────►│ http_execute ──────►│ ─────────────────► │
   │                    │                     │  1 load variables of environmentId (db)
   │                    │                     │  2 resolve {{vars}} in draft
   │                    │                     │  3 apply auth (header/query)
   │                    │                     │  4 build URL + query, headers, body
   │                    │                     │  5 spawn task, register AbortHandle
   │                    │                     │  6 send, stream body chunks (≤100 MB)
   │                    │                     │    → temp file + first 2 MB in RAM
   │                    │                     │  7 classify body, build preview
   │                    │                     │  8 record temp file (executionId)
   │                    │                     │  9 write history entry
   │ ◄───────────────── │ ◄────────────────── │ ◄── HttpResponse | AppError
   │ ignore if executionId no longer current for the tab
```

Details:

- The frontend sends the **current draft**, not a saved request id, because the
  tab may have unsaved edits. `requestId` is passed only to link history.
- Query parameters: the draft's `url` holds the URL **without** its query
  string; `params` (including disabled rows) is the source of truth. The URL
  bar shows base URL + enabled params and parses edits back into `params`.
  Rust appends enabled params after resolution, percent-encoding reserved
  characters and preserving valid existing `%XX` sequences.
- Default headers added by the client (`User-Agent: banqeer/<version>`,
  `Accept: */*`, `Accept-Encoding: gzip, deflate, br`) are shown in the header
  editor as read-only rows, so the "predictable" principle holds. A user header
  with the same name replaces the default.
- Bodies: `multipart` file parts and `binary` bodies are read in Rust from the
  path the user picked. `Content-Type` is set from the body type unless the
  user set it explicitly (multipart always uses the generated boundary).
- Timing: total duration from just before send until the body is fully read
  (`Instant`). Phase timings (DNS, TLS, TTFB) are out of scope.

## 4. Cancellation and timeouts

- The frontend generates `executionId` (UUID v4 via `crypto.randomUUID()`)
  before calling `http_execute`, so it can cancel immediately.
- Rust runs each execution in a `tokio` task and stores its `AbortHandle` in a
  `Mutex<HashMap<executionId, AbortHandle>>`. `http_cancel` aborts the task,
  which drops the in-flight `reqwest` future and closes the connection. The
  awaiting `http_execute` returns `AppError { code: "cancelled" }`. The entry
  is removed when the task ends either way.
- `http_cancel` for an unknown or finished id is a no-op success.
- The tab store tracks the current `executionId` per tab and drops any result
  whose id is no longer current (sending again, closing the tab).
- Cancelled executions are **not** recorded in history.
- Timeouts (settings, ADR-0006):
  - Connect timeout: fixed 30 s.
  - Total request timeout: user setting, default `0` (no limit), applied per
    request with `RequestBuilder::timeout`. The user can always cancel.
  - Exceeding a timeout returns a `network` error with
    `details.kind = "timeout"`.

## 5. Environment variable resolution

(ADR-0007.)

- Syntax: `{{name}}`. Surrounding whitespace inside the braces is ignored
  (`{{ name }}`). Names: letters, digits, `_`, `-`, `.`.
- Source: enabled variables of the environment passed as `environmentId`. With
  no active environment, nothing is resolved.
- Single pass, no recursion: a value that itself contains `{{x}}` is inserted
  literally.
- Unknown names are left as-is in the outgoing request; Rust returns their
  names in `HttpResponse.unresolvedVariables`, and the editor highlights them.
- Resolved fields: URL, param keys/values, header keys/values, JSON/raw body
  text, form-urlencoded fields, multipart text parts, all auth fields. File
  paths are not resolved.
- No escape syntax in the MVP.
- The editor highlights `{{...}}` tokens and shows values from the loaded
  environment for display only; the authoritative resolution is in Rust.

## 6. Authentication

(ADR-0006, user-approved behavior.)

- Request level only. No inheritance from folders or collections.
- Types: No Auth, Basic, Bearer Token, API Key (header or query parameter).
- Applied in Rust after variable resolution:
  - Basic → `Authorization: Basic base64(username:password)`
  - Bearer → `Authorization: Bearer <token>`
  - API Key → header `<key>: <value>` or query parameter `key=value`
- The auth-generated header **overrides** any manual header with the same name
  (case-insensitive). The header editor shows the generated header as a
  read-only row and marks the overridden manual row.
- Extension point: auth inheritance would add an `auth` column to folders and
  collections and a resolve step before "apply auth". Not built now.

## 7. Response processing and display

(ADR-0006, user-approved behavior.)

- Status code and status text (canonical reason phrase), total time, body size
  (decoded bytes).
- Headers are returned as an **ordered list with duplicates kept**
  (`[{key, value}]`), never collapsed into a map.
- Bodies are read chunk by chunk with a **hard limit of 100 MB**. Beyond that
  the execution fails with `network` / `details.kind = "bodyTooLarge"`.
- **The full body is never held in RAM.** Each chunk is written to a temporary
  file (see "Response file management"); only the first 2 MB are also kept in
  a preview buffer.
- Rust classifies the body from the content type and the preview buffer:
  - `text`: content type is textual (`text/*`, JSON, XML, JavaScript,
    form-urlencoded, `+json`, `+xml`) or, with no content type, the preview
    bytes are valid UTF-8. Decoded with the declared charset when present,
    otherwise UTF-8 (lossy), cut at a character boundary.
  - `binary`: everything else.
- Preview: text bodies are sent inline up to **2 MB** (`truncated: true`
  beyond). Binary bodies are not sent inline; the viewer shows type and size
  and offers "Save to file".
- The JSON view pretty-prints in the frontend (parse + format) with
  CodeMirror syntax highlighting; a parse failure falls back to raw text.
- **HTML is never rendered.** It is shown as text with HTML syntax
  highlighting. No iframe, no `innerHTML`.

### Response file management

(ADR-0006, revised.)

- **Disk-backed body store.** Rust streams every response body to
  `<app cache dir>/responses/<executionId>.body` while reading it. Memory use
  per execution is the preview buffer (≤ 2 MB) plus one chunk, regardless of
  body size. The store maps `executionId` → temporary file and, after a save,
  → saved path.
- **Save to file:** the frontend opens the native save dialog
  (`tauri-plugin-dialog`), then calls
  `response_save_body { executionId, filePath }`. Rust copies the temporary
  file to the chosen path with a streaming file copy (no full read into RAM)
  and records the saved path. Available for any response, not only large
  ones. If the temporary file no longer exists, Rust returns `not_found` and
  the UI asks the user to send the request again.
- **Cleanup policy for temporary files:**
  - Startup: delete and recreate `responses/` (also clears files left by a
    crash).
  - Normal exit: delete `responses/` (best effort; startup cleanup covers
    failures).
  - During a session: at most 50 files and 1 GB in total; the oldest files are
    deleted first when a new body would exceed the budget.
  - Cancelled, failed, and over-limit executions: their partial file is
    deleted immediately.
  - Files the user saved are copies outside `responses/` and are never
    deleted by banqeer.
- **Show in Folder / Klasörde Göster:** after a successful save the response
  panel shows this action. It calls
  `response_reveal_saved_file { executionId }`. Rust looks up the path **it**
  recorded (the webview cannot pass an arbitrary path), checks the file still
  exists, and calls `tauri_plugin_opener::reveal_item_in_dir`:
  - macOS: Finder opens the folder with the file selected.
  - Windows: Explorer opens the folder with the file selected.
  - Linux: the desktop file manager is asked through the freedesktop
    `org.freedesktop.FileManager1` D-Bus interface to show and select the
    file; where the file manager does not support it, the parent folder is
    opened without selection.
- The action is hidden until a save succeeds for the response shown. If the
  file was moved or deleted, Rust returns `not_found`, the UI shows a short
  message and hides the action.
- No OS-specific logic runs in React.

## 8. Request history

- Every completed execution (any status code) and every failed execution
  (network, TLS, timeout) creates a history entry. Cancelled executions do not.
- An entry stores the **unresolved** draft snapshot, method, unresolved URL,
  status, duration, size, response headers, and the response body up to 1 MB
  (text only; binary bodies are not stored).
- Resolved values (resolved URL, resolved headers) are **not** stored, so
  environment secrets do not leak into history.
- Retention: the newest 500 entries; older ones are deleted in the same
  transaction as the insert.
- A history write failure does not fail the request: the response is returned
  with `historyEntryId: null` and the error is logged.
- Replay opens the snapshot in a new tab (or sends it) with the **currently
  active** environment.

## 9. Local data persistence

(ADR-0009; schema in `database-schema.md`.)

- One SQLite file, `banqeer.db`, in the OS app-data directory (Tauri path API).
- WAL mode, `foreign_keys = ON`, single `SqlitePool`.
- Migrations embedded with `sqlx::migrate!()` and run at startup before the
  window loads data. A failed migration shows a blocking error screen; the
  database file is never deleted automatically.
- Runtime-checked queries (`sqlx::query_as`), covered by tests against an
  in-memory database that runs the real migrations.
- IDs: UUID v7, generated in Rust.
- Request parts (params, headers, body, auth) and tab drafts are JSON text
  columns, validated by serde on read.
- Settings and the tab session also live in SQLite (single storage mechanism).

## 10. Global settings

(User-approved addition to the MVP; ADR-0006.)

| Setting | Default | Notes |
| --- | --- | --- |
| `http.timeoutMs` | `0` (no limit) | Total request timeout |
| `http.followRedirects` | `true` | Max 10 redirects when on |
| `http.verifyTls` | `true` | When off, the UI shows a persistent, prominent warning |

- Stored in `app_settings`. Changing redirect or TLS settings rebuilds the
  shared `reqwest::Client` (held in an `RwLock`); the timeout is per request.
- When `verifyTls` is `false`:
  - a warning banner stays visible in the request area and the settings
    screen ("TLS certificate verification is disabled. Connections can be
    intercepted.");
  - every `HttpResponse` carries `tlsVerificationDisabled: true`, and the
    response panel shows a warning badge.
- No proxy UI. `reqwest` honors the standard proxy environment variables.
- No cookie jar. Cookies are visible in response headers and can be sent as a
  manual `Cookie` header.

## 11. Error handling

- Rust: one `AppError` enum (`thiserror`), serialized as
  `{ code, message, details? }` (see `ipc-contracts.md`).
- HTTP 4xx/5xx are **responses**, not errors.
- Network failures use `code: "network"` with `details.kind`:
  `dns | connect | tls | timeout | tooManyRedirects | bodyTooLarge | other`.
- Invalid URL or input → `validation` with `details.field`.
- Frontend: `lib/ipc` parses errors with Zod; an unknown shape becomes
  `internal`. Execution errors render in the response panel; other command
  failures show a toast.
- Error messages never include header values, body content, or variable values.
- Panics are not used for control flow; `unwrap` is limited to invariants that
  cannot fail.

## 12. Security and sensitive data

(ADR-0008.)

- **Secrets are stored in plaintext in SQLite in the MVP.** This is a
  deliberate MVP choice, stated in the README. OS credential store
  integration is planned for Version 2.
- Environment variables have an `is_secret` flag: masked in the UI, excluded
  from logs, and the single place a future credential store would take over.
- Auth fields can reference variables (`{{token}}`); the UI suggests this.
- Collection export includes request auth values as stored; the export dialog
  warns about this. cURL export with resolved variables warns that secrets may
  be included.
- Webview: strict CSP, no remote scripts, no rendering of response HTML,
  minimal Tauri capabilities (banqeer commands, `dialog` open/save). The
  `opener` plugin is used from Rust only and is not exposed to the webview.
- Filesystem: Rust reads body files only from paths the user picked in a
  dialog and reveals only files Rust itself saved.
- Temporary response files can contain sensitive data. They live only in the
  user's private app cache directory, are named by execution id (no URL or
  header data in names), and are deleted on exit, on the next start, or by the
  session budget.
- Logs (`tauri-plugin-log`, app log directory) contain no headers, bodies,
  variable values, or URLs with query strings.

## 13. Import and export

(ADR-0010.)

- cURL import/export in Rust (`codecs/curl`). Import returns a draft plus
  warnings for ignored flags.
- Collections: banqeer-native JSON only (`format: "banqeer.collection"`,
  `version: 1`). Postman and other formats are out of the MVP.

## 14. Testing strategy

(ADR-0011.) Summary:

- Rust unit tests: variables, auth, URL/query building, response
  classification, codecs.
- Rust DB tests: in-memory SQLite with real migrations.
- Rust HTTP tests: a local mock server (`wiremock`) for status, headers,
  redirects, timeouts, cancellation, large and binary bodies.
- Rust body store tests: the 100 MB limit stops the stream and deletes the
  partial temporary file; cancel/failure cleanup; session budget; startup
  cleanup; save copies the full file.
- IPC contract tests: Rust writes JSON fixtures of IPC types; Vitest parses
  them with the Zod schemas.
- Frontend: Vitest for stores and `lib/ipc` (IPC mocked at the `lib/ipc`
  boundary), React Testing Library for key components.
- No automated E2E in the MVP; a manual smoke checklist per release, including
  "Show in Folder" on all three platforms.

## 15. Platform compatibility

(ADR-0012.)

| Platform | Target | Webview |
| --- | --- | --- |
| macOS | 10.15+ (Tauri 2 minimum) | WKWebView |
| Windows | 10 and 11 | WebView2 (installer bootstraps it if missing) |
| Linux | Distributions with `webkit2gtk-4.1` (e.g. Ubuntu 22.04+, Fedora 38+) | WebKitGTK |

Platform-sensitive features: "Show in Folder" (file selection depends on the
Linux file manager), native dialogs, TLS trust store (rustls with platform
roots; exact `reqwest` feature flags confirmed at bootstrap).

## Key flows

### Save a request
The frontend sends the tab draft to `request_save`. Rust persists it and
returns the stored record. The tab's saved snapshot is replaced, which clears
the dirty flag.

### Startup
Rust opens (or creates) the database, runs migrations, loads settings, and
builds the HTTP client. The frontend then loads settings, collections,
environments, and the saved tab session.

## Open technical questions

Resolved questions point to the ADR that answers them.

| # | Question | Status |
| --- | --- | --- |
| Q1 | Package manager | pnpm (ADR-0012) |
| Q2 | Shared IPC types | Hand-written TS + Zod, fixture contract tests (ADR-0005) |
| Q3 | Secret storage | Plaintext SQLite in MVP, credential store in V2 (ADR-0008) |
| Q4 | Collection format | banqeer JSON only (ADR-0010) |
| Q5 | Variable syntax | `{{name}}`, single pass (ADR-0007) |
| Q6 | SQLx query checking | Runtime queries + DB tests (ADR-0009) |
| Q7 | TLS backend, disabling verification | rustls with platform roots; global toggle (ADR-0006). Verified in task 0001: `reqwest` 0.13.5 default features (`default-tls` = `rustls`: rustls + `aws-lc-rs` + `rustls-platform-verifier`, i.e. OS roots and verifier) plus `gzip`, `brotli`, `deflate`, `multipart`, `stream`; see `dependencies.md` |
| Q8 | Cookies, redirects, proxies, timeouts | No cookie jar; redirect/timeout/TLS settings; proxy via env vars (ADR-0006) |
| Q9 | Large bodies | 2 MB preview, 100 MB limit, save to file (ADR-0006) |
| Q10 | Timing detail | Total time only (ADR-0006) |
| Q11 | ID strategy | UUID v7 (ADR-0009) |
| Q12 | Tab session storage | SQLite (ADR-0009) |
| Q13 | Tailwind v4 + shadcn/ui with Vite + Tauri | **Resolved** (task 0001): Tailwind 4.3 via `@tailwindcss/vite` works with Vite 8 in `tauri dev` and `tauri build`; shadcn/ui CLI 4.23 `add button` works with a hand-written `components.json` and theme in `src/index.css` (no `tw-animate-css`). The CLI imported `cn` from an npm package named `cn`; it was removed and the import pointed to `@/lib/utils`. Check generated imports on every `shadcn add` |
| Q14 | cURL parsing | Rust (ADR-0010) |
| Q15 | Supported OS versions | See section 15 (ADR-0012) |
| Q16 | CSP details for CodeMirror (inline styles) | **Resolved** (task 0001): CSP in `tauri.conf.json` (`default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data:`, `connect-src ipc: http://ipc.localhost`, `object-src`/`frame-src` `'none'`, `base-uri`/`form-action` `'none'`). An empty CodeMirror editor and the shell run with zero `securitypolicyviolation` events in the macOS webview (dev and embedded-asset builds, checked with a temporary probe outside the repo). Zod 4's `new Function` probe was reported as a `script-src` violation; fixed with `z.config({ jitless: true })` in `src/lib/ipc/zod-config.ts`. No `'unsafe-eval'`. `'unsafe-inline'` in `style-src` is kept deliberately for style attributes set by CodeMirror/Radix. In `tauri dev` the probe also saw zero violations, including Vite's HMR websocket (`ws://localhost:1420`); whether Tauri enforces this CSP on the dev server URL was not determined, so a `devCsp` is not configured |
| Q17 | `reveal_item_in_dir` selection behavior on common Linux file managers | **Open**: verify during implementation. Task 0001 confirmed the API exists: `tauri_plugin_opener::reveal_item_in_dir<P: AsRef<Path>>(path)` in `tauri-plugin-opener` 2.7.3 |
