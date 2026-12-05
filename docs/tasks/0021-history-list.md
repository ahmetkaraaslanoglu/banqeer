# 0021. History list

- Status: In review
- Assigned agent: senior-implementer (React list, tabs store actions)
- Related ADRs: 0005, 0008, 0009, 0011
- Related docs: `docs/product/mvp.md` (History),
  `docs/architecture/ipc-contracts.md#history`, `docs/tasks/0007-history.md`,
  `docs/tasks/0010-tab-execution.md`

## Goal

Make history usable from the UI: browse sent requests in the sidebar's
History section, open one in a new tab with its recorded response, replay
it, and delete entries. The backend (task 0007) and the history store
already exist.

## Scope

In scope:
- `features/history/history-list.tsx`: the History section (replaces
  "Coming soon").
- Day grouping, filtering, and labels (`features/history/history-view.ts`).
- Tabs store actions `openHistoryEntry` and `replayHistoryEntry`; a tab
  opened from history shows the recorded response.
- Response viewer: a "From history" note; no Save to file / Show in Folder
  for a recorded response.

Out of scope:
- Any Rust change (no server-side search; filtering covers loaded pages).
- Changing the 500-entry limit or adding settings for it.
- The collections menu fix and the empty-state designs (task 0022).

## Specification

### Section (`history-list.tsx`)

- Loads the first page when shown and the store is `idle`; after that the
  store refreshes itself after each send (existing behavior).
- Header: "History" and a "Clear history" icon button (trash,
  `aria-label="Clear history"`, disabled with no entries) → alert dialog
  "Clear history?" / "All N loaded entries and older ones are deleted. This
  cannot be undone." → `clear()`.
- A filter field (`aria-label="Filter history"`): case-insensitive match on
  the URL or the method, over the loaded entries.
- Entries newest first, grouped by local day with headings "Today",
  "Yesterday", or a date ("Dec 3, 2026").
- Row (`role="listitem"`, 28 px): short colored method (as in the tree),
  the URL without its `http(s)://` scheme (monospace, truncated, full URL
  as title), then the status code colored by class (or "Error" in red for
  a failed execution); the time (HH:MM) in the title. No duration (user
  feedback: too busy).
- Click a row: `openHistoryEntry(id)`. "…" menu and right-click: "Open in
  new tab", "Replay", "Delete" (no confirmation).
- "Load more" button at the end when `hasMore`; "Loading…" while loading.
- Empty: "No requests sent yet." Filter without results: "No matches."
- The store error shows under the header (`role="alert"`).

### Tabs store

- `openHistoryEntry(id)`: `getHistoryEntry(id)`, then a scratch tab with
  `entry.request` and a title from the URL (host and path without the
  query; "Untitled request" for an empty URL); its execution is the
  recorded result: status `done` with a response built from the entry (no
  body → binary; `responseBody` → text with `responseBodyTruncated`), or
  status `error` with `{ code: errorCode, message: errorMessage }` for a
  failed one; `fromHistory` = `createdAt`. Returns the tab id, or `null`
  with the tabs store error set.
- `replayHistoryEntry(id)`: same tab without the recorded result, then
  `send(tabId)` (uses the active environment, as the contract says).
- `TabExecution` gains `fromHistory: string | null` (the entry's time);
  every live send sets it back to `null`.

### Response viewer

- With `fromHistory`: a note "From history, <date time>" in the status
  row; Save to file and Show in Folder are hidden (the temporary body is
  gone); Copy stays.

## Files expected to change

- `src/features/history/history-list.tsx`, `history-view.ts` (create, with
  tests)
- `src/features/tabs/store.ts` (+ tests)
- `src/features/response-viewer/response-viewer.tsx`,
  `response-actions.tsx` (+ tests)
- `src/app/app-shell.tsx` (+ test)
- `docs/architecture/folder-structure.md`, `docs/tasks/0021-history-list.md`;
  status of `0020` set to Done

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies; no Rust or capability changes.
- Components call store actions only.
- Never log URLs, drafts, or response data.
- Accessible names on every control.

## Acceptance criteria

- [x] Tests cover:
  - grouping by day (today, yesterday, older; local time), labels, filter
    by URL and method, tab titles from URLs;
  - list: loads when shown, grouped rows with method / status / duration /
    error, filter and no matches, empty state, load more, open on click,
    menu items (open, replay, delete), clear with confirmation, error;
  - store: open builds the recorded response (text, truncated, binary,
    failed), replay sends, `fromHistory` cleared by a live send, failure
    sets the error;
  - response viewer: history note, save actions hidden.
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [x] Manual check (user): send a few requests (one failing), see them
      grouped under Today, filter, open one and see its response, replay,
      delete one, clear all.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- A recorded response has no temporary body file in Rust; save actions
  must stay hidden for it.
- Replay uses the currently active environment, not the one recorded.

## Implementation notes

- `recordedExecution(entry)` (tabs store) builds the tab execution from a
  history entry: `executionId` is `history:<id>` (never sent to Rust, since
  save actions are hidden), status `done` or `error`; an unknown stored
  error code becomes `internal`.
- `TabExecution.fromHistory` is reset by `send` (on start and on every
  result), so a replay or a new send shows a live result.
- Rows ignore clicks that bubble from their menu through the React portal
  (same fix as the environments tree).
- The clear dialog says every recorded request is deleted (the backend
  clears all entries, not only the loaded pages).

