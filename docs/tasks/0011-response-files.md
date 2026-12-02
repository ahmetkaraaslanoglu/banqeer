# 0011. Save response bodies and show them in the folder

- Status: In review
- Assigned agent: senior-implementer (file I/O in Rust, Tauri plugin,
  IPC, Zustand)
- Related ADRs: 0004, 0005, 0006, 0011, 0012
- Related docs: `docs/product/mvp.md` (Responses),
  `docs/architecture/ipc-contracts.md#response-files`,
  `docs/architecture/decisions/0006-http-execution-engine.md` (Save,
  cleanup), `docs/tasks/0006-http-execute.md`,
  `docs/tasks/0010-tab-execution.md`

## Goal

Let the user keep a response: copy the full body of an execution to a file
picked in the native save dialog, then reveal that file in Finder / Explorer
/ the Linux file manager. This is the only way to get large (over 2 MB) and
binary bodies, which are never shown inline (ADR-0006).

## Scope

In scope:
- `models/response.rs`: `SavedBody { saved_path, bytes_written }`.
- `http/body_store.rs`: copying a body to a user path and remembering the
  saved path per execution.
- `commands/response.rs`: `response_save_body`,
  `response_reveal_saved_file`; registered in `lib.rs`.
- Frontend: `lib/ipc/schemas/response.ts`, `lib/ipc/commands/response.ts`,
  the tab store actions `saveResponseBody` and `revealSavedResponse`, a
  pure `suggestedFileName(response)` helper.
- IPC contract fixture `saved_body.json`.
- Doc updates.

Out of scope:
- Buttons, the "Show in Folder / Klasörde Göster" label, and the "send
  again" message (UI task; the store exposes `savedPath` and the error).
- Saving request bodies or other files.
- Keeping saved-path records across restarts (contract: they do not
  survive).
- New dependencies or capability changes: `tauri-plugin-dialog` (frontend,
  `dialog:allow-save` already granted) and `tauri-plugin-opener` (Rust only)
  are installed since task 0001.

## Specification

### Rust: `models/response.rs`

- `SavedBody { saved_path: String, bytes_written: u64 }`, camelCase,
  `deny_unknown_fields`, `Serialize` + `Deserialize`.

### Rust: `http/body_store.rs`

- New field `saved: Mutex<HashMap<Uuid, PathBuf>>`.
- `save_body(&self, id: &Uuid, target: &Path) -> Result<SavedBody, AppError>`:
  - source = `get(id)`; missing (unknown, failed, or evicted by the budget)
    → `not_found` ("The response body is no longer available. Send the
    request again.");
  - `target` must be absolute → else `validation` with
    `field = "filePath"`; a target inside the responses directory is
    rejected the same way (it would be deleted by cleanup);
  - copies to `<target>.banqeer-part` in the same folder with `std::fs::copy`
    (a streaming OS copy, never the preview), then renames it over
    `target`, so a failed copy never leaves a half-written file at the
    chosen path; the part file is removed on failure; failures → `io`
    without the path in the message;
  - records `target` for `id` (a later save replaces it) and returns the
    path as given and the bytes copied.
- `saved_file(&self, id: &Uuid) -> Result<PathBuf, AppError>`: the recorded
  path if it still exists as a file, else `not_found`.
- Eviction and `discard` do not touch saved records or saved files
  (ADR-0006: user copies are never cleaned up).

### Commands (`commands/response.rs`)

- `response_save_body(execution_id: String, file_path: String) -> SavedBody`:
  parses `execution_id` as a UUID (`validation`, `field = "executionId"`),
  runs `save_body` on a blocking thread (`spawn_blocking`) so a large copy
  does not block the async runtime.
- `response_reveal_saved_file(execution_id: String) -> ()`: `saved_file`,
  then `tauri_plugin_opener::reveal_item_in_dir(path)`; an OS failure →
  `io` ("The file could not be shown in its folder."). The webview never
  passes a path.

### Frontend

`src/lib/ipc/schemas/response.ts`: `SavedBodySchema` (`z.strictObject`).

`src/lib/ipc/commands/response.ts`: `saveResponseBody(executionId, filePath)`,
`revealSavedFile(executionId)`.

`src/features/tabs/store.ts`:
- `TabExecution` gets `savedPath: string | null`. It is cleared whenever a
  new result replaces the response (`done`, `error`) and kept while sending
  and on `cancelled` (the shown response is unchanged then).
- `suggestedFileName(response)` (exported, pure): `response` plus an
  extension from the content type (`json`, `html`, `xml`, `txt` for
  `text/plain`, `csv`, `png`, `jpg`, `gif`, `svg`, `webp`, `pdf`, `zip`,
  else `bin`; parameters such as `; charset=utf-8` ignored).
- `saveResponseBody(tabId): Promise<SavedBody | null>`:
  1. no response for the tab → `null`;
  2. opens `save({ defaultPath: suggestedFileName(response) })` from
     `@tauri-apps/plugin-dialog`; the user cancelling the dialog → `null`
     with no error;
  3. calls `saveResponseBody(response.executionId, path)`;
  4. on success sets `savedPath`, but only if the tab still shows that same
     response (another send may have replaced it meanwhile); returns the
     result. Failures set the store `error` and return `null`.
- `revealSavedResponse(tabId): Promise<boolean>`: no `savedPath` → `false`;
  calls `revealSavedFile(response.executionId)`; `not_found` clears
  `savedPath` (the file was moved or deleted, so the action disappears) and
  sets `error`; other failures set `error`.

### Contract fixture

`saved_body.json`: one `SavedBody`.

## Files expected to change

- `src-tauri/src/models/response.rs` (create), `models/mod.rs`
- `src-tauri/src/http/body_store.rs`
- `src-tauri/src/commands/response.rs` (create), `commands/mod.rs`,
  `src-tauri/src/lib.rs`
- `src-tauri/tests/ipc_fixtures.rs`, `fixtures/ipc/saved_body.json`
  (create, generated)
- `src/lib/ipc/schemas/response.ts` (+ test),
  `src/lib/ipc/commands/response.ts` (+ test),
  `src/lib/ipc/contract.test.ts`
- `src/features/tabs/store.ts`, `src/features/tabs/execution.test.ts`
  (and optionally `src/features/tabs/response-files.test.ts`, create)
- `docs/architecture/ipc-contracts.md`, `docs/architecture/folder-structure.md`,
  `docs/tasks/0011-response-files.md`; status of `0010` set to Done

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies; no capability changes; no migration.
- Never log paths, bodies, or execution content.
- The reveal command only ever uses a path Rust recorded.

## Acceptance criteria

- [x] Tests cover:
  - Rust: save copies the full body (larger than the 2 MiB preview) byte
    for byte and returns its size; overwrites an existing target; unknown,
    discarded, and evicted executions → `not_found`; relative path and a
    path inside the responses directory → `validation`; a target in a
    missing folder → `io` with no part file left; `saved_file` after a
    save, after the saved file was deleted (`not_found`), and with nothing
    saved; a later save replaces the record; eviction keeps the record;
    invalid `executionId` → `validation`;
  - Vitest: schema, wrappers (names and args), `suggestedFileName`, store:
    dialog cancelled, success sets `savedPath`, a newer response meanwhile
    does not get it, `savedPath` cleared by the next result and kept on
    cancel, failures set `error`, reveal success, reveal `not_found` clears
    `savedPath`; fixture parses.
- [x] `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
      `cargo test` pass; `pnpm typecheck && pnpm lint && pnpm test` pass.
- [ ] Manual check (user, `pnpm tauri dev`, later with the UI or from the
      devtools console): save a response and reveal it in Finder.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- The reveal path is never taken from the webview.
- Copy goes through a part file and a rename.
- Saved copies are outside the cleanup paths.

## Implementation notes

- `suggestedFileName` also maps any `+json` type (e.g.
  `application/problem+json`) to `json`.
- The reveal command itself (the OS call) has no automated test; its path
  lookup (`saved_file`) and id parsing are tested.
- Store tests are in `src/features/tabs/response-files.test.ts`;
  `execution.test.ts` was only updated for the new `savedPath` field.
- The manual check above is still open.

