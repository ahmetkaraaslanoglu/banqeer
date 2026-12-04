# 0018. Collections sidebar and save UI

- Status: In review
- Assigned agent: senior-implementer (React tree, dialogs, store wiring)
- Related ADRs: 0004, 0005, 0011
- Related docs: `docs/product/mvp.md` (Organization),
  `docs/architecture/ipc-contracts.md#collections`,
  `docs/tasks/0008-collections.md`, `docs/tasks/0009-tabs-session.md`,
  `docs/tasks/0014-app-shell.md`

## Goal

Make collections usable from the UI: browse collections, folders, and
saved requests in the sidebar, open requests in tabs, create, rename,
duplicate, move, and delete items, and save tabs (Cmd/Ctrl+S, Save as, and
from the unsaved-changes dialog). The backend (task 0008) and the store
actions (tasks 0008, 0009) already exist.

## Scope

In scope:
- `features/collections/collection-tree.tsx`: the Collections section of
  the sidebar (replaces "Coming soon").
- Item menus (right-click and a "…" button): New request, New folder,
  Rename, Duplicate, Move to…, Delete.
- Inline rename; delete confirmation.
- `features/collections/save-dialog.tsx` (Save as) and
  `move-dialog.tsx`, sharing a location picker.
- Cmd/Ctrl+S, and a "Save" choice in the "Close without saving?" dialog.

Out of scope (later tasks):
- Drag and drop reordering and moving.
- Collection import / export menu items and the secret warning (cURL and
  collection menus task).
- Collection descriptions in the UI, search / filter in the tree.
- Persisting which folders are expanded across restarts.
- Any Rust change.

## Specification

### Tree (`collection-tree.tsx`, `tree-state.ts`)

- Header row: the "Collections" heading (as now) and a "+" button
  (`aria-label="New collection"`).
- No collections: "No collections yet." and a "New collection" button.
- `role="tree"` (`aria-label="Collections"`); each collection, folder, and
  request is a `role="treeitem"` row (28 px, `text-xs`) with
  `aria-level`, and `aria-expanded` for collections and folders.
  Children: folders first, then requests, each in `sortOrder` (as the
  tree from Rust).
- Collections and folders: a chevron and a folder icon; clicking the row
  toggles it. Requests: the short colored method (as in the tab bar) and
  the name; clicking opens it with `openSavedRequest(id)` (activates an
  open tab or opens a new one).
- The request of the active tab is highlighted (`aria-selected`).
- Expanded ids are kept in a small Zustand store (`tree-state.ts`,
  memory only); new collections start expanded; creating an item inside a
  folder expands its parents.
- Loading / error: the collections store `error` is shown under the
  header (`role="alert"`) after a failed action.

### Item menus

- A "…" button on each row (`aria-label="<name> actions"`, visible on
  hover / focus) and the same items on right-click (radix `ContextMenu`
  and `DropdownMenu` sharing one item list).
- Collection: New request, New folder, Rename, Duplicate, Delete.
- Folder: New request, New folder, Rename, Duplicate, Move to…, Delete.
- Request: Open, Rename, Duplicate, Move to…, Delete.
- New request: `saveRequest({ id: null, …, name: "New request", draft:
  createEmptyDraft() })`, then opens it and starts renaming it.
  New folder / New collection: created as "New folder" / "New
  collection", then renamed inline.

### Inline rename

- The row's name becomes an input (`aria-label="Name"`), text selected.
- Enter or blur saves (`updateCollection` / `updateFolder` / for a request
  `saveRequest` with its stored draft and new name: the store fetches the
  saved request first); Escape cancels; an empty name cancels. Open tabs
  pick up the new title through `syncWithCollections`.
- Renaming a request does not save the tab's unsaved draft.

### Delete

- An alert dialog "Delete <name>?" with "Cancel" and "Delete"; for a
  collection or folder: "Everything inside it is deleted too."; for a
  request: "This cannot be undone.". Open tabs of deleted requests become
  scratch tabs (existing `syncWithCollections`).

### Location picker, Save as, Move to

- `LocationPicker`: a list (`role="listbox"`, `aria-label="Location"`) of
  every collection and folder, indented by depth, one selectable; for a
  move, the moved folder and its descendants are left out.
- Save as (`save-dialog.tsx`, radix `Dialog`): "Save request" title, a
  "Name" field (tab title, or "New request" for "Untitled request"), the
  location picker (default: the tab's collection / folder, else the first
  collection), "Cancel" / "Save". With no collections the picker shows a
  "Collection name" field instead and saving creates that collection
  first. Calls `saveTabAs(tabId, target)`; errors stay in the dialog.
- Move to (`move-dialog.tsx`): "Move <name>" with the picker and
  "Move"; calls `moveItem({ kind, id, targetCollectionId,
  targetFolderId, index })` with the target list length as index (placed last; Rust takes a `u32`). Moving to
  the current parent is allowed (a no-op move to the end).

### Saving tabs

- Cmd/Ctrl+S anywhere in the app (`app-shell.tsx` key handler,
  `preventDefault`): a linked tab → `saveTab`; a scratch tab → the Save as
  dialog. Nothing when no tab is open.
- The "Close without saving?" dialog gains "Save": a linked tab saves and
  closes; a scratch tab opens Save as and closes after a successful save.
  Its buttons become "Cancel", "Don't save", "Save".
- A failed `saveTab` shows the tabs store error as before (in the tab bar
  area, `role="alert"`), and the tab stays dirty.

## Files expected to change

- `src/features/collections/`: `collection-tree.tsx`, `tree-state.ts`,
  `item-menu.tsx`, `rename-input.tsx`, `delete-dialog.tsx`,
  `location-picker.tsx`, `save-dialog.tsx`, `move-dialog.tsx` (create,
  with tests); `store.ts` (+ test) only if a small helper is needed
  (e.g. `renameRequest`)
- `src/components/ui/dialog.tsx` (create, radix `Dialog` in the style of
  `alert-dialog.tsx`)
- `src/app/app-shell.tsx` (+ test): tree in the sidebar, Cmd/Ctrl+S, the
  shared save dialog
- `src/features/tabs/tab-bar.tsx` (+ test): "Save" in the close dialog
- `docs/architecture/folder-structure.md`,
  `docs/tasks/0018-collections-sidebar.md`; status of `0017` set to Done

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies (radix `ContextMenu`, `DropdownMenu`, `Dialog`,
  `AlertDialog` are in `radix-ui`); no Rust or capability changes.
- Components call store actions only.
- Never log names, drafts, or ids.
- Accessible names on every control.

## Acceptance criteria

- [x] Tests cover:
  - tree: empty state, nested rendering order, expand / collapse,
    opening a request, active request highlighted;
  - menus: items per kind, new collection / folder / request (created,
    expanded, rename started), duplicate, delete with confirmation
    (Cancel keeps), right-click opens the same menu;
  - rename: Enter saves, Escape and empty cancel, request rename keeps the
    tab's unsaved draft;
  - location picker: indentation order, excludes a moved folder's subtree;
  - Save as: defaults, with and without collections, error kept in the
    dialog; Move to: calls `moveItem` with the target;
  - Cmd/Ctrl+S for linked and scratch tabs; close dialog Save / Don't save
    / Cancel.
- [x] `pnpm typecheck && pnpm lint && pnpm test` pass; Rust checks still
      pass (no Rust changes).
- [ ] Manual check (user): in `pnpm tauri dev`, create a collection with a
      nested folder, save a tab into it with Cmd+S, rename, duplicate,
      move, delete, restart and see the tree and tabs restored.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- Renaming a saved request uses `request_save` with the stored draft, not
  the tab's draft, so unsaved edits stay unsaved.
- Delete cascades in Rust; the UI only confirms.

## Implementation notes

- `itemActions` (`item-actions.ts`) holds the sidebar actions (create,
  rename, duplicate, delete, move) so menus, dialogs, and tests share them.
- The collections store gained `renameRequest(id, name)`: it reads the
  stored request and saves it with the new name and its stored draft.
- Menus prevent focus from returning to their trigger on close, so the
  rename field keeps focus. F2 also starts renaming a focused row.
- `useSaveAs` (in `tree-state.ts`) holds the Save as dialog's tab and an
  `afterSave` callback; `save-tab.ts` has `saveOrAsk` (used by Cmd/Ctrl+S
  and the close dialog) and `useSaveShortcut`.
- The close dialog's buttons are "Cancel", "Don't save", "Save".
- `app-shell.tsx` shows the tabs store error under the tab bar with a
  Dismiss button (e.g. a failed Cmd+S save).
- Fix after the user's check: Move to sent `Number.MAX_SAFE_INTEGER` as the
  index, which does not fit Rust's `u32` and failed to deserialize
  ("Unexpected error from item_move"). It now sends the target list's
  length (`lastIndex` in `item-actions.ts`).
