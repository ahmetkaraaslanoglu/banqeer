# 0006. Send and cancel requests (`http_execute`, `http_cancel`)

- Status: In review
- Assigned agent: senior-implementer (reqwest engine, tokio tasks, body
  store, IPC, Zod)
- Related ADRs: 0005, 0006, 0007, 0008, 0011
- Related docs: `docs/architecture/system-overview.md` (sections 3, 4, 6, 7,
  "Response file management", 10, 11, 12),
  `docs/architecture/ipc-contracts.md#http`,
  `docs/tasks/0003-http-settings-client.md`,
  `docs/tasks/0004-request-draft-variables.md`,
  `docs/tasks/0005-environments.md`

## Goal

Implement the request lifecycle of `system-overview.md` section 3 in Rust:
load variables, resolve the draft, apply auth, build URL, headers and body,
send with the shared client in a cancellable task, stream the body to a
temporary file with the 100 MB limit, classify it, and return `HttpResponse`.
Add `http_cancel`, the disk-backed body store with its session budget, and the
frontend wrappers. This is the core of the MVP; every piece it needs exists
since tasks 0003–0005.

## Scope

In scope:
- `models/http.rs`: `ExecuteInput`, `HttpResponse`, `ResponseBody`,
  `ResponseHeader`.
- `http/auth.rs`, `http/build.rs`: draft → `reqwest::Request`.
- `http/executions.rs`: `executionId` → `AbortHandle` registry.
- `http/response.rs`: chunked read with limit, preview, classification,
  decoding.
- `http/body_store.rs`: temporary body files, session budget, deletion of
  partial files, exit cleanup (startup reset exists).
- `http/mod.rs`: `execute()` orchestration; network error mapping.
- `commands/http.rs`: `http_execute`, `http_cancel`; registered in `lib.rs`.
- `state.rs`: `AppState` gains `executions` and `body_store`; `HttpState`
  gains `snapshot()` (settings and client from one lock read).
- `lib.rs`: delete `responses/` on normal exit (`RunEvent::Exit`).
- Frontend: `lib/ipc/schemas/http.ts`, `lib/ipc/commands/http.ts`, tests.
- IPC contract fixture `fixtures/ipc/http_response.json`.
- Doc updates; status of tasks 0002–0005 set to `Done` (merged).

Out of scope:
- **History** (writing entries, `history_*` commands): task 0007. Until then
  `historyEntryId` is always `null` (the contract allows `null`).
- `response_save_body`, `response_reveal_saved_file` (later task; the body
  store keeps what they need: the file per `executionId`).
- Tab store, send/cancel UI, response viewer, TLS banner (UI tasks).
- Phase timings, cookie jar, proxy UI, per-request settings (ADR-0006).

## Specification

### Input and output (`models/http.rs`)

- `ExecuteInput { execution_id: String, request: RequestDraft, environment_id: Option<String>, request_id: Option<String> }`
  (the four `http_execute` arguments).
- `HttpResponse` exactly as in `ipc-contracts.md#shared-types`
  (camelCase). `headers: Vec<ResponseHeader { key, value }>`.
  `ResponseBody`: `#[serde(tag = "kind")]`, `Text { text, truncated }`,
  `Binary {}` (empty struct variant, as in task 0004).
- `executionId` must parse as a UUID (any version), otherwise `validation`
  with `field = "executionId"`. The temporary file name uses the parsed
  UUID's hyphenated lower-case form, never the raw string.
- `requestId` is accepted and unused until history (0007).

### Lifecycle (`http::execute`)

Before spawning (in the command's future; errors return immediately, nothing
is registered or written):
1. Validate `executionId`; an id already in flight → `validation`
   (`executionId`).
2. `db::environments::load_variables(environmentId)` (`not_found` if the
   environment does not exist).
3. `variables::resolve_draft` → resolved draft + `unresolvedVariables`.
4. Take `HttpState::snapshot()` (settings + client together).
5. Build the request (`build.rs`, below), including opening body files.

Then:
6. Spawn a `tokio` task, register its `AbortHandle` under the id, and await
   it. Inside: start the `Instant`, send, read the body (`response.rs`),
   stop the clock.
7. When the task ends in any way, remove the registry entry.
8. Cancelled (task aborted) → `AppError { code: "cancelled" }`; failed →
   mapped error. In both cases delete the partial body file (best effort).
9. Success → register the file in the body store (budget, below) and return
   `HttpResponse` with `tlsVerificationDisabled = !settings.verify_tls` of
   the snapshot and `historyEntryId: null`.

### Request building (`build.rs`, `auth.rs`)

URL:
- The resolved `url` is trimmed. It must start with `http://` or `https://`
  (case-insensitive), otherwise `validation` (`field = "url"`, "The URL must
  start with http:// or https://."). No scheme is guessed (predictable).
- Enabled params with a non-empty key or value are appended in order, then
  an API Key query parameter (auth, below). Separator: `?`, or `&` if the URL
  already contains `?`. A `#fragment` in the URL stays after the query.
- Keys and values are percent-encoded: unreserved characters
  (`A-Z a-z 0-9 - . _ ~`) and `! $ ' ( ) * , ; : @ / ?` are kept, a `%`
  followed by two hex digits is kept as is, every other byte is `%XX`
  encoded (space → `%20`, `&`, `=`, `+`, `#`, `%`, non-ASCII UTF-8 bytes).
- The result is parsed with `reqwest::Url`; failure → `validation` (`url`).

Headers:
- Enabled rows with a non-empty key, in order, duplicates kept (`append`).
- Invalid name or value → `validation` with
  `field = "headers.<index>.key"` / `".value"` (index in the draft).
- Auth header (below) removes every manual header with the same name
  (case-insensitive) and is inserted once.
- Content type from the body, unless an enabled manual `Content-Type` row
  exists; for `multipart` the generated boundary type always wins and manual
  `Content-Type` rows are removed.
- Client defaults (`User-Agent`, `Accept: */*`, `Accept-Encoding`) come from
  `reqwest`; a manual header with the same name replaces the default.

Auth (applied to the resolved draft):
- `none`: nothing.
- `basic`: `Authorization: Basic base64(username:password)` (built with
  `RequestBuilder::basic_auth`-equivalent encoding; no new dependency).
- `bearer`: `Authorization: Bearer <token>`.
- `apiKey`: empty key → `validation` (`auth.key`). `in: header` → header
  `<key>: <value>` (invalid → `validation` `auth.key` / `auth.value`);
  `in: query` → appended as the last query parameter.

Body:
- `none`: no body.
- `json`: text as is; default `Content-Type: application/json`.
- `raw`: text as is; `Content-Type: <contentType>` when not empty.
- `formUrlEncoded`: enabled fields with a non-empty key or value,
  `application/x-www-form-urlencoded` encoding (space → `+`, everything but
  `A-Z a-z 0-9 * - . _` encoded); default content type of that name.
- `multipart`: enabled parts in order; text parts as text fields; file parts
  streamed from `filePath` with the file name as part file name and a MIME
  type guessed from nothing (`application/octet-stream`). Missing or
  unreadable file → `io` error with `field = "body.parts.<index>.filePath"`.
- `binary`: `filePath: null` → `validation` (`body.filePath`); otherwise the
  file is streamed (`tokio::fs::File` → `reqwest::Body`), unreadable → `io`
  (`body.filePath`); default `Content-Type: application/octet-stream`.
- File paths are never resolved (ADR-0007) and never logged.
- Total timeout: `RequestBuilder::timeout(timeoutMs)` when `timeoutMs > 0`.

### Response (`response.rs`)

- `status`, `statusText` (`StatusCode::canonical_reason()`, `""` if none),
  headers as `[{key, value}]` in the order `HeaderMap` iterates (all values
  of a name together, in insertion order); non-UTF-8 values decoded lossily.
  `contentType` = the `Content-Type` header or `null`.
- Body read with `Response::chunk()`; each chunk is written to
  `<responses>/<executionId>.body`; the first 2 MiB (2 × 1024 × 1024 bytes)
  are also kept in memory. Above 100 MiB → stop, delete the file, error
  `network` / `bodyTooLarge`.
- `sizeBytes` = decoded bytes written. `durationMs` = whole milliseconds.
- Classification: `text` when the content type's essence is `text/*`,
  `application/json`, `application/xml`, `application/javascript`,
  `application/x-www-form-urlencoded`, or ends with `+json` / `+xml`; or when
  there is no content type and the preview is valid UTF-8 (an incomplete
  final sequence at the 2 MiB cut counts as valid). Everything else is
  `binary`.
- Text decoding: `charset` parameter via `encoding_rs::Encoding::for_label`,
  otherwise UTF-8 (lossy). For UTF-8, an incomplete trailing sequence is cut
  before decoding. `truncated = sizeBytes > preview length`.
- HTML is returned as text like any other text type (never rendered).

### Errors (`http/mod.rs`)

`reqwest::Error` → `AppError::network(kind, fixed message)`:
`is_timeout` → `timeout`; `is_redirect` → `tooManyRedirects`; `is_connect`
with a DNS cause in the source chain → `dns`, with a TLS/certificate cause →
`tls`, otherwise `connect`; everything else → `other`. Messages are fixed
texts; the reqwest error text (which contains the URL) is never forwarded or
logged. File write failures → `io`.

### Cancellation (`executions.rs`, `http_cancel`)

- `Executions` holds `Mutex<HashMap<String, AbortHandle>>` (std mutex, never
  held across `.await`). `register`, `cancel(id) -> bool`, `remove`.
- `http_cancel { executionId }` aborts the task; unknown or finished ids are
  a no-op success. The awaiting `http_execute` returns `cancelled`; the
  partial file is deleted.

### Body store (`body_store.rs`)

- `BodyStore { dir, entries: Mutex<VecDeque<(id, size)>> }`, created at
  startup after `reset_responses_dir`, kept in `AppState` (`Arc`).
- `path_for(id)`, `register(id, size)` (then evict oldest files while there
  are more than 50 or the total exceeds 1 GiB; the new file is never
  evicted by its own registration), `discard(id)` (delete a partial file),
  `get(id) -> Option<PathBuf>` (for the later save task).
- `remove_dir(dir)` on `RunEvent::Exit` (best effort, errors logged without
  paths).

### Frontend

`src/lib/ipc/schemas/http.ts`: `ResponseBodySchema` (discriminated on
`kind`), `ResponseHeaderSchema`, `HttpResponseSchema` (`z.strictObject`,
`status` int 100–999, non-negative ints for size and duration).

`src/lib/ipc/commands/http.ts`:
- `executeRequest({ executionId, request, environmentId, requestId })` →
  `http_execute`, parsed with `HttpResponseSchema`.
- `cancelRequest(executionId)` → `http_cancel` (`z.null()`).
- `newExecutionId()` → `crypto.randomUUID()`.

### Contract fixture

`fixtures/ipc/http_response.json`: a JSON text response, a truncated text
response with unresolved variables and `tlsVerificationDisabled: true`, a
binary response, and a response with duplicate headers and
`contentType: null`.

## Files expected to change

- `src-tauri/src/models/http.rs` (create), `models/mod.rs` (modify)
- `src-tauri/src/http/mod.rs` (modify), `build.rs`, `auth.rs`,
  `executions.rs`, `response.rs` (create), `body_store.rs` (modify)
- `src-tauri/src/commands/http.rs` (create), `commands/mod.rs` (modify)
- `src-tauri/src/state.rs` (modify), `src-tauri/src/lib.rs` (modify)
- `src-tauri/tests/ipc_fixtures.rs` (modify),
  `fixtures/ipc/http_response.json` (create, generated)
- `src/lib/ipc/schemas/http.ts`, `schemas/http.test.ts`,
  `commands/http.ts`, `commands/http.test.ts` (create)
- `src/lib/ipc/contract.test.ts` (modify)
- `docs/architecture/ipc-contracts.md` (modify: HTTP section notes, file
  locations, `historyEntryId` null until 0007)
- `docs/architecture/folder-structure.md`,
  `docs/architecture/dependencies.md` (modify: bootstrap/usage notes)
- `docs/tasks/0002…0005` (modify: status `Done`),
  `docs/tasks/0006-http-execute.md` (this file)

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies. Use `reqwest` (with `stream`, `multipart`),
  `tokio`, `encoding_rs`, `percent-encoding`, `uuid`. Base64 for Basic auth
  is hand-written (a few lines) unless `reqwest`'s `basic_auth` can be used
  directly on the builder, which is preferred.
- Must not change: accepted ADRs, migrations, IPC shapes in
  `ipc-contracts.md`, existing fixtures, `AppError` shape.
- Logs never contain URLs, header values, bodies, file paths, variable
  names or values. Error messages never contain them either.

## Acceptance criteria

- [ ] `http_execute` and `http_cancel` behave as specified and are
      registered.
- [ ] Tests cover (wiremock for network tests):
  - build: URL scheme check; params appended and encoded (space, `&`, `=`,
    `+`, `#`, non-ASCII, existing `%20` kept, invalid `%zz` encoded);
    disabled and empty rows skipped; existing `?` and `#fragment`; API Key
    query appended last; headers order and duplicates; invalid header →
    field; auth header overrides manual header case-insensitively; each body
    type sends the expected bytes and content type; manual `Content-Type`
    wins except for multipart; missing binary/multipart file → `io` with
    field; `binary` with `null` path → `validation`;
  - variables resolved from the environment; unresolved names returned;
  - response: status, status text, duplicate headers, content type, size,
    text/binary classification table, charset decoding (e.g. ISO-8859-9),
    truncation at 2 MiB with a multi-byte character at the cut, HEAD
    without body;
  - limits and errors: body over 100 MiB → `bodyTooLarge` and no file left
    (a streamed mock body; the limit may be lowered through a test-only
    parameter to keep the test fast); timeout setting → `timeout`;
    connection refused → `connect`; unknown host → `dns` (if the platform
    resolver allows it offline, otherwise documented as a manual check);
    redirects follow/none per settings; error messages contain no URL;
  - cancellation: cancel during a delayed response → `cancelled`, file
    deleted, registry empty; cancel of an unknown id is a no-op; duplicate
    in-flight id rejected; invalid `executionId` rejected;
  - body store: file written per execution; budget evicts oldest by count
    and by size (small test limits); `discard` removes partial files;
  - `tlsVerificationDisabled` mirrors the settings snapshot;
  - Vitest: schemas accept every variant and reject extra fields; wrappers
    pass the right command names and argument names; contract fixture
    parses.
- [ ] `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
      `cargo test` pass; `pnpm typecheck && pnpm lint && pnpm test` pass.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- No `std::sync::Mutex`/`RwLock` guard across an `.await`.
- The file name comes from the parsed UUID only (no path traversal).
- Partial files are deleted on every failure path, including abort.
- `reqwest::Error` text is never logged or forwarded (it contains the URL).
- `Accept-Encoding`: if the user sets it manually, reqwest may stop
  decompressing; record the observed behavior.
- Manual check: send to a self-signed endpoint with `verifyTls` on (`tls`
  error) and off (success, `tlsVerificationDisabled: true`).

## Implementation notes

- The execution id is reserved before the variables are loaded (not after
  building), so a cancel that arrives while files are being opened is
  honored as soon as the task starts. A drop guard removes the registry
  entry, aborts the task, and deletes the body file on every exit path,
  including when the `http_execute` future itself is dropped.
- Multipart file parts use `reqwest::multipart::Part::file`, which sets the
  part's MIME type from the file extension (`application/octet-stream` when
  unknown) instead of always `application/octet-stream`.
- Query keys and values are encoded by a hand-written encoder (keeps valid
  `%XX`); `percent-encoding` stays unused. A param with an empty value is
  sent as `key` (no `=`).
- `execute_with_limit` exists so the body-limit test runs with a 1000-byte
  limit; `execute` uses 100 MiB.
- End-to-end tests live in `src-tauri/src/http/execute_tests.rs` (not in the
  file list above). The DNS test (`*.invalid` host) passed on macOS.
- Manual checks still open: self-signed TLS endpoint with `verifyTls` on and
  off; behavior when the user sets `Accept-Encoding` manually.
