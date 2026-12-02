# 0010. Sending requests from tabs

- Status: In review
- Assigned agent: senior-implementer (Zustand, cross-store flow,
  concurrency)
- Related ADRs: 0004, 0005, 0006, 0011
- Related docs: `docs/architecture/system-overview.md` (sections 1, 3, 4),
  `docs/architecture/ipc-contracts.md#http`,
  `docs/tasks/0006-http-execute.md`, `docs/tasks/0009-tabs-session.md`

## Goal

Make a tab able to send its request: the tab store calls `http_execute`
with the tab's current draft and the active environment, tracks the
execution per tab, supports cancel, and drops results that are no longer
current (`system-overview.md` sections 3 and 4). Frontend only; the Rust
commands exist since task 0006.

## Scope

In scope:
- `src/features/tabs/store.ts`: per-tab execution state and the `send`,
  `cancel` actions; `closeTab` cancels a running execution.
- Tests in `src/features/tabs/store.test.ts` (or a new
  `execution.test.ts` next to it if the file gets long).
- Doc updates (task file, a short note in `ipc-contracts.md#http`).

Out of scope:
- Saving the response body and "Show in Folder" (`response_save_body`,
  `response_reveal_saved_file`, next task; the execution state gets its
  `savedPath` field there).
- Request editor, response viewer, send button, unresolved-variable and TLS
  warnings in the UI (UI tasks; the state exposes what they need).
- Persisting responses (`database-schema.md#tab_session`: not persisted).
- Any Rust change.

## Specification

### State

- `TabExecution = { status: "idle" | "sending" | "done" | "error" | "cancelled", executionId: string | null, response: HttpResponse | null, error: AppError | null }`.
- Kept in the store as `executions: Record<tabId, TabExecution>`, **not**
  inside `Tab`, so response updates never trigger the debounced
  `tabs_save` (only `tabs` and `activeTabId` do).
- `selectTabExecution(state, tabId)` returns the entry or an idle default
  (`status: "idle"`, everything `null`).
- `executionId` is set only while `sending`; it is the id the store will
  accept a result for.

### `send(tabId): Promise<void>`

1. Unknown tab → no-op.
2. If the tab is already `sending`, the previous execution is cancelled
   (`cancelRequest`, fire and forget; its result will be ignored).
3. `executionId = newExecutionId()`; state becomes `sending` with that id.
   The previous `response` stays visible while sending; `error` is cleared.
4. Calls `executeRequest({ executionId, request: tab.draft, environmentId, requestId: tab.requestId })`
   with `environmentId` = `selectActiveEnvironmentId` of the environments
   store at send time.
5. When it settles, the result is applied **only** if the tab still exists
   and its current `executionId` is the same id; otherwise it is dropped.
   - success → `done`, `response` = the result, `error` = `null`;
   - `IpcError` with code `cancelled` → `cancelled`, response kept;
   - any other error → `error`, `error` = the `AppError`, `response` =
     `null` (an older response next to a new error would mislead).
   - In every applied case `executionId` becomes `null`.
6. After an applied result that is not `cancelled`, the history store
   reloads (`useHistoryStore.getState().load()`), but only if it has been
   loaded before (status not `idle`), so sending does not load history the
   UI never asked for.

### `cancel(tabId): Promise<void>`

- Only while `sending`: state becomes `cancelled` with `executionId: null`
  at once (so a late result is dropped), then `cancelRequest(oldId)`. A
  failing `cancelRequest` sets the store `error`; the tab stays
  `cancelled`.

### `closeTab`

- A running execution of the closed tab is cancelled (`cancelRequest`, fire
  and forget) and its `executions` entry is removed.

### Notes

- The draft is read at send time; edits made while sending do not change
  the request in flight.
- `requestId` is passed only to link history (`system-overview.md` §3).
- Sending works for scratch and linked tabs alike.

## Files expected to change

- `src/features/tabs/store.ts`, `src/features/tabs/store.test.ts`
  (and optionally `src/features/tabs/execution.test.ts`, create)
- `docs/architecture/ipc-contracts.md`, `docs/tasks/0010-tab-execution.md`;
  status of `0009` set to Done

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies; no Rust changes; no IPC shape changes.
- Never log drafts, responses, or URLs.

## Acceptance criteria

- [x] Tests cover:
  - send: arguments (current draft, active environment or `null`,
    `requestId` of a linked tab), `sending` → `done` with the response;
    previous response visible while sending;
  - error → `error` with the `AppError` and no response; `cancelled` from
    Rust → `cancelled`;
  - sending twice: the first execution is cancelled and its late result is
    ignored, the second one applies;
  - cancel: immediate `cancelled`, `http_cancel` called with the id, a late
    success is ignored; cancel when not sending is a no-op; failing cancel
    sets `error`;
  - closing a sending tab cancels it and a late result creates no entry;
  - history reload after an applied result only when history was loaded,
    not after cancel;
  - execution changes do not trigger `tabs_save`.
- [x] `pnpm typecheck && pnpm lint && pnpm test` pass; Rust checks still
      pass (`cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
      `cargo test`).

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- The "current executionId" check is the only guard against stale results;
  every path that ends an execution clears it first.
- Executions live outside `tabs` on purpose (persistence).

## Implementation notes

- Tests are in the new `src/features/tabs/execution.test.ts`.
- `IDLE_EXECUTION` is the default returned by `selectTabExecution`.
- A cancel or a second send never waits for `http_cancel`; the stale-id
  check is what makes the old result harmless.

