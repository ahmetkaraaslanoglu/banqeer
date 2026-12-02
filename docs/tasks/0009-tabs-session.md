# 0009. Tab session and tab store

- Status: In review
- Assigned agent: senior-implementer (SQLx, IPC, Zod, Zustand across
  stores)
- Related ADRs: 0004, 0005, 0008, 0009, 0011
- Related docs: `docs/product/mvp.md` (Organization, Persistence),
  `docs/architecture/database-schema.md#tab_session`,
  `docs/architecture/ipc-contracts.md#tabs-session`,
  `docs/architecture/system-overview.md` (sections 1, key flows "Save a
  request" and "Startup"), `docs/tasks/0008-collections.md`

## Goal

Keep open request tabs across restarts and give the UI one place to work
with tabs: the `tabs_load` / `tabs_save` commands over `tab_session`, and a
`tabs` Zustand store that opens, closes, edits, and saves tabs with
unsaved-change detection (MVP: "multiple open request tabs, with
unsaved-change indication"; "open tabs persist locally").

## Scope

In scope:
- `models/tab.rs`: `TabState` (`ipc-contracts.md#shared-types`), validation.
- `db/tabs.rs`: load and replace-all save.
- `commands/tabs.rs`: `tabs_load`, `tabs_save`; registered in `lib.rs`.
- Frontend: `lib/ipc/schemas/tab.ts`, `lib/ipc/commands/tabs.ts`,
  `features/tabs/store.ts` (Zustand), with tests.
- IPC contract fixture `tab_state.json`.
- Doc updates (contract notes, bootstrap notes).

Out of scope:
- Tab bar, request editor, and dirty-dot UI (UI task).
- Sending from a tab: execution state, `executionId`, response and
  saved-file state in the tab store (next task, "tab execution"; the store
  shape leaves room for it).
- Persisting responses with tabs (`database-schema.md`: not persisted).
- Reordering tabs by drag (UI task; the store keeps an order the UI can
  change later).

## Specification

### Rust: `models/tab.rs`

- `TabState { id: String, request_id: Option<String>, title: String, draft: Option<RequestDraft>, position: i64, is_active: bool }`,
  camelCase, `deny_unknown_fields`. Doc comment: drafts can hold secrets,
  never log (ADR-0008).
- `validate_session(tabs: &[TabState]) -> Result<(), AppError>`:
  - every `id` non-empty and unique → else `validation` with
    `field = "tabs.<index>.id"`;
  - every `title.trim()` non-empty → else `field = "tabs.<index>.title"`;
  - at most one `is_active` → else `field = "tabs"`.
  - Limit: at most 100 tabs (`field = "tabs"`), so a runaway frontend cannot
    write without bound.

### Rust: `db/tabs.rs`

- `save(pool, tabs: &[TabState])`: validate, then one transaction: delete all
  rows, insert each tab with `position` = its index in the array (the input
  `position` is ignored, the array order is the truth), `draft_json` = serde
  JSON of the draft or `NULL`, `request_id` via
  `(SELECT id FROM requests WHERE id = ?)` so an unknown or deleted request
  becomes `NULL` instead of failing.
- `load(pool) -> Vec<TabState>` ordered by `position`, then `id`:
  - a `draft_json` that does not parse is loaded as `draft: null` and a
    warning without values is logged (a corrupt row must not block startup);
  - more than one active row (only possible by hand-editing) → only the
    first stays active.

### Commands

- `tabs_load() -> Vec<TabState>`
- `tabs_save(tabs: Vec<TabState>) -> ()` (argument name `tabs`).

### Frontend

`src/lib/ipc/schemas/tab.ts`: `TabStateSchema` (`z.strictObject`, reuses
`RequestDraftSchema`), list schema.

`src/lib/ipc/commands/tabs.ts`: `loadTabs()`, `saveTabs(tabs)`.

`src/features/tabs/store.ts` (Zustand):

- `Tab` (in memory): `id`, `requestId`, `collectionId`, `folderId` (location
  of the linked request, `null` for scratch tabs), `title`, `draft`
  (current), `savedDraft` (last saved snapshot, `null` for scratch tabs).
- Dirty rule, as a selector `isTabDirty(tab)`: linked tab → `draft` differs
  from `savedDraft` (deep compare); scratch tab → `draft` differs from
  `createEmptyDraft()`.
- State: `tabs: Tab[]`, `activeTabId`, `status` (`idle | loading | ready |
  error`), `error`.
- Actions:
  - `load()`: `tabs_load`, then `request_get` for every linked tab (in
    parallel). Linked tab: `savedDraft` = stored draft, `title` = request
    name, `draft` = the session draft if present, else the stored draft.
    Linked request not found: becomes a scratch tab with its session draft,
    or is dropped if it had none. Other `request_get` errors keep the tab as
    scratch with its session draft (or drop it). Active tab = the flagged
    one, else the first. No tabs → nothing open (the UI shows an empty
    state).
  - `newTab()`: an empty scratch tab titled "Untitled request", appended
    and activated. Ids from `crypto.randomUUID()`.
  - `openDraft(draft, title)`: a scratch tab with that draft (used by
    history "open in new tab").
  - `openSavedRequest(id)`: activates an existing tab linked to `id`, else
    `request_get` and opens a clean linked tab.
  - `closeTab(id)`: removes it; if it was active, the tab to its right (else
    left) becomes active. Closing does not ask about unsaved changes (the UI
    does that with `isTabDirty`).
  - `setActiveTab(id)`, `updateDraft(id, draft)`.
  - `saveTab(id)`: linked tab → `request_save` with its id and location;
    `saveTabAs(id, { collectionId, folderId, name })`: always creates a new
    saved request (`id: null`) and links the tab to it. Both set
    `savedDraft` = the saved draft, `title` = saved name, reload the
    collections store, and return the `SavedRequest` (or `null` on failure
    with `error` set). Edits made while the save was in flight stay dirty.
  - Sync with collections: the tabs store subscribes to the collections
    store; when a new tree arrives, linked tabs whose request is no longer
    in it become scratch tabs (keeping their current draft, so nothing typed
    is lost), and linked tabs take the request's current name, collection,
    and folder.
- Persistence: every change to tabs, drafts, or the active tab schedules
  `tabs_save` after 500 ms (debounced; `system-overview.md` section 1). The
  session sent: array order, `draft` = current draft for scratch tabs and
  for dirty linked tabs, `null` for clean linked tabs; `isActive` for the
  active tab. `flushSession()` saves at once (for app close later). A save
  failure sets `error` and is retried on the next change. Nothing is
  persisted before `load()` finished, so an early save cannot wipe the
  stored session.
- Not called from the app shell yet.

### Contract fixture

`tab_state.json`: a clean linked tab (`draft: null`), a dirty linked tab, a
scratch tab, exactly one active.

## Files expected to change

- `src-tauri/src/models/tab.rs` (create), `models/mod.rs`
- `src-tauri/src/db/tabs.rs` (create), `db/mod.rs`
- `src-tauri/src/commands/tabs.rs` (create), `commands/mod.rs`,
  `src-tauri/src/lib.rs`
- `src-tauri/tests/ipc_fixtures.rs`, `fixtures/ipc/tab_state.json` (create,
  generated)
- `src/lib/ipc/schemas/tab.ts` (+ test), `src/lib/ipc/commands/tabs.ts`
  (+ test), `src/lib/ipc/contract.test.ts`
- `src/features/tabs/store.ts` (+ test), `src/features/tabs/.gitkeep`
  (delete)
- `docs/architecture/ipc-contracts.md`, `docs/architecture/folder-structure.md`,
  `docs/tasks/0009-tabs-session.md`; status of `0008` set to Done

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies (deep compare is a small local helper).
- Must not change: accepted ADRs, migrations, existing IPC shapes and
  fixtures, `AppError` shape.
- Never log drafts, titles, or URLs.

## Acceptance criteria

- [x] Tests cover:
  - Rust: save/load round trip (order from the array, drafts and `null`
    drafts); save replaces the previous session; unknown `requestId`
    stored as `null`; deleting a request sets `request_id` to `NULL`;
    validation (duplicate id, empty title, two active, over 100 tabs) with
    nothing written; corrupt `draft_json` loads as `null`; two active rows
    load with one active;
  - Vitest: schema (strict, nullable draft), wrappers (names and args);
    store: load (clean linked, dirty linked, scratch, missing request with
    and without draft, active selection), new/open/close (active neighbour),
    `openSavedRequest` reuses a tab, dirty rule, save and save-as (collections
    reloaded, edits during save stay dirty), collections sync (deleted →
    scratch, renamed → new title), debounced persistence (one call after
    several changes, payload shape, nothing before load), error paths;
    fixture parses.
- [x] `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
      `cargo test` pass; `pnpm typecheck && pnpm lint && pnpm test` pass.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- `tabs_save` replaces the whole session in one transaction; array order is
  the position.
- A clean linked tab stores no draft; its content comes from the saved
  request on load.
- Deleting a request in the app turns its tabs into scratch tabs with the
  draft kept.

## Implementation notes

- Debounced persistence and the collections sync are store subscriptions
  at the end of `features/tabs/store.ts`; persistence only runs when the
  store was already `ready` before the change, so `load()` itself never
  triggers a save.
- `jsonEqual` (structural compare, key order ignored) lives in the store
  file and backs `isTabDirty`.
- After a save the collections store reloads; the sync then finds the
  request in the fresh tree. A tree that does not contain a linked request
  turns that tab into a scratch tab with its draft kept.

