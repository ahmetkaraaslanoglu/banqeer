# 0006. HTTP execution engine, settings, auth, and responses

- Status: Accepted
- Date: 2026-11-27
- Revised: 2026-11-27 (response bodies moved from an in-memory cache to
  disk-backed temporary files, at the user's request)

## Context

Requests run in Rust with `reqwest` (ADR-0001). The MVP needs send and cancel,
predictable headers and auth, safe handling of large or binary responses, and
(user-approved) global timeout, redirect, and TLS verification settings.
Covers open questions Q7, Q8, Q9, Q10.

## Decision

### Execution and cancellation
- `http_execute` receives the current draft and a frontend-generated
  `executionId`. Rust resolves variables, applies auth, builds the request,
  sends it, processes the response, and writes history.
- Each execution runs in a `tokio` task whose `AbortHandle` is stored by
  `executionId`. `http_cancel` aborts it; the result is `AppError cancelled`.
  Unknown ids are a no-op. The frontend ignores results for executions it no
  longer tracks. Cancelled executions are not stored in history.

### Settings (global only)
- `http.timeoutMs` (default `0` = no limit), applied per request.
- `http.followRedirects` (default `true`, max 10 hops).
- `http.verifyTls` (default `true`). When off, the UI shows a persistent,
  prominent warning, and each response carries `tlsVerificationDisabled`.
- Fixed connect timeout of 30 s.
- One shared `reqwest::Client`, rebuilt when redirect or TLS settings change.
- TLS: rustls with platform certificate roots (exact feature flags confirmed
  at bootstrap). Proxies only through standard environment variables.
- **No cookie jar** in the MVP.

### Auth
- Request level only; no folder or collection inheritance.
- None, Basic, Bearer, API Key (header or query).
- Applied after variable resolution. The generated header overrides a manual
  header with the same name; the UI shows it as a read-only row.

### Responses
- Headers as an ordered list with duplicates.
- Body read chunk by chunk with a hard limit of **100 MB**
  (`network/bodyTooLarge`).
- **Disk-backed bodies.** Every response body is streamed chunk by chunk to a
  temporary file `<app cache dir>/responses/<executionId>.body`. RAM holds
  only the current chunk and the first 2 MB (the preview buffer). The full
  body is never held in memory.
- Rust classifies the body as `text` or `binary` from the content type and the
  preview buffer; text previews up to **2 MB** go inline, binary bodies are
  never inline. History stores the first 1 MB of text bodies, taken from the
  preview buffer.
- HTML is shown as text only, never rendered.
- **Save:** the frontend opens the native save dialog; `response_save_body`
  copies the temporary file to the chosen path with a streaming file copy and
  records the saved path. After a save, `response_reveal_saved_file` reveals
  the file through `tauri-plugin-opener`'s `reveal_item_in_dir`, using only
  the path Rust recorded.
- **Temporary file cleanup:**
  - On startup, the whole `responses/` directory is deleted and recreated.
    This also removes files left by a crash.
  - On normal exit, the directory is deleted (best effort).
  - During a session, a disk budget applies: at most 50 files and 1 GB in
    total. When a new body would exceed it, the oldest files are deleted
    first.
  - Partial files from cancelled, failed, or over-limit executions are
    deleted immediately.
  - Files saved by the user are copies outside this directory and are never
    touched by cleanup.
- Timing: total duration only.

## Alternatives considered

- **Cancellation with `CancellationToken` + `select!`:** equivalent behavior,
  adds `tokio-util`. Task abort is enough because dropping the future cancels
  the request.
- **Per-request settings** (timeout, TLS per request): more flexible, more UI
  and storage. Global settings cover the MVP.
- **Default total timeout (e.g. 30 s):** protects against hangs but breaks
  slow downloads and long polls without a visible reason. Cancel is always
  available, so the default is no limit.
- **native-tls:** uses the OS TLS stack everywhere but behaves differently per
  platform and needs OpenSSL on Linux. rustls with platform roots gives
  consistent behavior and still trusts corporate CAs.
- **In-memory body cache** (the first version of this ADR: ≤ 20 entries,
  ≤ 256 MB): no file lifecycle to manage, but it can hold hundreds of MB of RAM
  for as long as the app runs, which conflicts with the "lightweight" goal.
  Replaced by disk-backed files.
- **Spill-over (memory for small bodies, disk only above 2 MB):** avoids a
  file write for small responses, but small bodies would still need a RAM
  cache to be saved later, which brings back two storage paths. Writing every
  body to disk keeps one path; the cost of writing small files is negligible.
- **Keeping only the preview and re-sending the request to save the full
  body:** no temporary files, but a second request can have side effects
  (POST, DELETE) and return different data.
- **Reveal via hand-written per-OS commands** (`open -R`, `explorer /select,`,
  D-Bus): more code and platform edge cases than using the opener plugin.
- **Rendering HTML in a sandboxed iframe:** useful, but a security surface.
  Out of the MVP.

## Consequences

- Memory per execution is bounded at about 2 MB (preview buffer) plus one
  chunk, whatever the body size.
- Disk use is bounded by the session budget (50 files / 1 GB) and reset on
  every start.
- Every response costs one temporary file write. For typical API responses
  this is a few KB and not noticeable.
- Responses whose temporary file was deleted by the budget cannot be saved;
  the user sends the request again (`not_found`).
- Temporary files can contain sensitive response data. They live in the
  user's private app cache directory and are short-lived.
- Disabling TLS verification affects all requests; the warning makes that
  visible.
- "Show in Folder" may open the folder without selecting the file on Linux
  file managers that lack FileManager1 support.
