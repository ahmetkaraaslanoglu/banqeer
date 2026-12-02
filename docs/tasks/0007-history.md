# 0007. Request history

- Status: In review
- Assigned agent: senior-implementer (SQLx, `http::execute` integration,
  IPC, Zod, Zustand)
- Related ADRs: 0005, 0006, 0008, 0009, 0011
- Related docs: `docs/architecture/system-overview.md` (section 8),
  `docs/architecture/database-schema.md#history_entries`,
  `docs/architecture/ipc-contracts.md#history`,
  `docs/tasks/0006-http-execute.md`

## Goal

Record every sent request automatically and expose the history to the
frontend: `http_execute` writes an entry (unresolved snapshot plus response
metadata and up to 1 MB of text body), keeps the newest 500, and returns
`historyEntryId`; the four `history_*` commands list, read, delete, and
clear entries. This completes the execution contract from task 0006 and is
what "replay a history entry" in the MVP builds on.

## Scope

In scope:
- `models/history.rs`: `HistoryEntrySummary`, `HistoryEntry`.
- `db/history.rs`: insert with pruning, list with cursor paging, get,
  delete, clear.
- `http/mod.rs`: write the entry after a completed or failed send and fill
  `historyEntryId`.
- `commands/history.rs`: `history_list`, `history_get`, `history_delete`,
  `history_clear`; registered in `lib.rs`.
- Frontend: `lib/ipc/schemas/history.ts`, `lib/ipc/commands/history.ts`,
  `features/history/store.ts` (Zustand), with tests.
- IPC contract fixtures `history_entry.json` and `history_summary.json`.
- Doc updates (contract notes, `historyEntryId` note from 0006).

Out of scope:
- History list UI, "open in new tab", replay (UI and tab-store tasks; replay
  is a frontend action per the contract).
- Search or filtering of history (not in the MVP).
- Storing resolved URLs, headers, or bodies (forbidden by ADR-0008).

## Specification

### Which executions are recorded

- Recorded: every execution that reached the send step, whether it returned
  a response (any status) or failed while sending or reading (`network` of
  any kind, `io` while writing the body file).
- Not recorded: `cancelled`, and errors **before** sending (invalid
  `executionId`, unknown environment, `validation` of URL/headers/auth/body,
  unreadable body files). Nothing was sent in those cases.
- A history write failure never changes the execution result: the response
  is returned with `historyEntryId: null` (or the original error is
  returned) and a warning without values is logged.

### Rust: `models/history.rs`

- `HistoryEntrySummary { id, method: HttpMethod, url, status_code: Option<u16>, duration_ms: Option<u64>, error_code: Option<String>, created_at }`.
- `HistoryEntry`: the summary fields plus `request_id`, `environment_id`,
  `request: RequestDraft`, `status_text`, `size_bytes`,
  `response_headers: Option<Vec<ResponseHeader>>`, `content_type`,
  `response_body: Option<String>`, `response_body_truncated: bool`,
  `error_message` (`ipc-contracts.md#shared-types`; flattened, camelCase).
- `NewHistoryEntry` (internal, not serialized over IPC): what `execute`
  passes to the insert.

### Rust: `db/history.rs`

- `pub const MAX_ENTRIES: i64 = 500`, `pub const MAX_BODY_BYTES: usize = 1024 * 1024`.
- `insert(pool, entry: &NewHistoryEntry) -> Result<String, AppError>`, one
  transaction:
  - id = `Uuid::now_v7()`, `created_at` = `now_sql!()`;
  - `request_snapshot_json` = serde JSON of the **unresolved** draft;
    `method`, `url` = the unresolved method and URL;
  - `request_id` / `environment_id` are stored only if the row still exists
    (`(SELECT id FROM requests WHERE id = ?)`), otherwise `NULL`, so a
    deleted request or environment never makes the insert fail;
  - success: status, status text, duration, size, headers JSON, content
    type; text bodies: the decoded preview cut to at most 1 MiB at a
    character boundary, `response_body_truncated` = cut or the preview was
    already truncated; binary bodies: `NULL`, not truncated;
  - failure: `error_code` (serialized `ErrorCode`), `error_message`
    (`AppError.message`, already safe), status columns `NULL`,
    `duration_ms` = time until the failure;
  - prune: `DELETE FROM history_entries WHERE id NOT IN (SELECT id FROM history_entries ORDER BY id DESC LIMIT 500)`.
- `list(pool, limit, before: Option<&str>) -> Vec<HistoryEntrySummary>`:
  newest first (`ORDER BY id DESC`), `WHERE id < before` when given.
  `limit` must be 1–200, otherwise `validation` (`field = "limit"`).
- `get(pool, id) -> HistoryEntry`: `not_found` if missing; a snapshot or
  headers column that does not parse → `database` error ("A history entry
  could not be read."), never a panic.
- `delete(pool, id)`: `not_found` if missing. `clear(pool)`: deletes all.

### Rust: `http::execute`

- `execute_with_limit` measures the duration also for failures, then calls
  `db::history::insert` for the recorded cases above. The successful
  response carries the returned id.
- `HttpResponse.history_entry_id` comment updated (no longer always `None`).

### Commands

- `history_list(limit: u32, before: Option<String>) -> Vec<HistoryEntrySummary>`
- `history_get(id: String) -> HistoryEntry`
- `history_delete(id: String) -> ()`
- `history_clear() -> ()`

### Frontend

`src/lib/ipc/schemas/history.ts`: `HistoryEntrySummarySchema`,
`HistoryEntrySchema` (`z.strictObject`, reusing `RequestDraftSchema`,
`HttpMethodSchema`, `ResponseHeaderSchema`), list schema.

`src/lib/ipc/commands/history.ts`: `listHistory({ limit, before })`,
`getHistoryEntry(id)`, `deleteHistoryEntry(id)`, `clearHistory()`.

`src/features/history/store.ts` (Zustand):
- State: `entries: HistoryEntrySummary[]`, `status`, `hasMore: boolean`,
  `loadingMore: boolean`, `error`.
- `PAGE_SIZE = 50`. `load()` replaces with the first page (also used to
  refresh after a send); `loadMore()` appends the next page using the last
  id as `before` (no-op while loading or when `hasMore` is false);
  `hasMore` = the page was full. `remove(id)`, `clear()`; failures keep the
  list and set `error`.
- Not called from the app shell yet.

### Contract fixtures

`history_summary.json` (a success and a failure summary) and
`history_entry.json` (a text success with headers, a binary success, a
network failure with `null` response fields, each with a full draft).

## Files expected to change

- `src-tauri/src/models/history.rs` (create), `models/mod.rs`,
  `models/http.rs` (doc comment)
- `src-tauri/src/db/history.rs` (create), `db/mod.rs`
- `src-tauri/src/http/mod.rs`, `src-tauri/src/http/execute_tests.rs`
- `src-tauri/src/commands/history.rs` (create), `commands/mod.rs`,
  `src-tauri/src/lib.rs`
- `src-tauri/tests/ipc_fixtures.rs`, `fixtures/ipc/history_summary.json`,
  `fixtures/ipc/history_entry.json` (create, generated)
- `src/lib/ipc/schemas/history.ts` (+ test), `src/lib/ipc/commands/history.ts`
  (+ test), `src/lib/ipc/schemas/http.ts` (comment),
  `src/lib/ipc/contract.test.ts`
- `src/features/history/store.ts` (+ test), `src/features/history/.gitkeep`
  (delete)
- `docs/architecture/ipc-contracts.md`, `docs/architecture/folder-structure.md`,
  `docs/tasks/0007-history.md`

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies.
- Must not change: accepted ADRs, migrations, IPC shapes, existing
  fixtures, `AppError` shape.
- Never store resolved values; never log URLs, headers, bodies, or messages
  that could contain them.

## Acceptance criteria

- [ ] Tests cover:
  - insert of a text response, a binary response (body `NULL`), a failure;
    snapshot stored unresolved (a `{{token}}` header value stays literal
    while the server received the secret); body cut at 1 MiB on a character
    boundary with `truncated`; unknown `request_id` / `environment_id`
    stored as `NULL`;
  - pruning keeps exactly the newest 500 (insert 503, oldest 3 gone);
  - list order and cursor paging, `limit` bounds, `before` of the last
    entry returns an empty page;
  - get round trip and `not_found`; corrupt snapshot → `database` error;
    delete and clear;
  - `execute`: response carries an id that `get` returns; a network failure
    is recorded with its error code; cancelled and pre-send validation
    errors are not recorded; a history write failure still returns the
    response with `historyEntryId: null` (e.g. table dropped in the test
    database);
  - Vitest: schemas, wrappers (names and args), store paging (`hasMore`,
    `before`), remove, clear, error paths; fixtures parse.
- [ ] `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
      `cargo test` pass; `pnpm typecheck && pnpm lint && pnpm test` pass.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- Insert and prune are one transaction.
- The snapshot is the draft **as received**, before resolution.
- History failures are logged without any value and never fail the send.

## Implementation notes

- The spawned task now returns `(result, duration)` so failures carry a
  duration too; sending moved into a small `send()` helper in `http/mod.rs`.
- `HistoryOutcome` / `NewHistoryEntry` live in `models/history.rs` and
  borrow from the execution, so nothing is copied twice.
- Tests for the `execute` integration are in `http/execute_tests.rs`; the
  "history write fails" case drops the table in the test database.
