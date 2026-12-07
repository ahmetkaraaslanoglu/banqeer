# 0026. Drag and drop: collection tree and tabs

- Status: In review
- Assigned agent: senior-implementer (pointer interactions, tree logic)
- Related ADRs: 0004, 0011
- Related docs: `docs/architecture/ipc-contracts.md#collections-folders-requests`
  (`item_move`), `docs/tasks/0018-collections-sidebar.md`,
  `docs/tasks/0009-tabs-session.md`

## Goal

Move and reorder requests and folders by dragging them in the Collections
tree, and reorder open tabs by dragging them in the tab bar. `item_move`
(task 0008) and the tab session order (task 0009) already exist.

## Scope

In scope:
- Tree: drag a request or a folder; drop before / after a sibling of the
  same kind, or into a folder or collection.
- Tabs: drag a tab to a new position.
- A drop indicator (line between rows, highlight on a target), Escape
  cancels, folders open after hovering ~600 ms while dragging.

Out of scope:
- Reordering collections or environments (no IPC for their order yet).
- Dragging between windows, files from the OS, or touch input.
- Any Rust or IPC change.

## Specification

### Mechanism

- Our own pointer-event drag (`features/drag/use-pointer-drag.ts`): a drag
  starts after the pointer moves 4 px with the button held; a floating
  label (the item's name, with its icon) follows the pointer; the hovered
  target is found with `document.elementFromPoint` and
  `data-drop-*` attributes. No HTML5 drag and drop: Tauri's file drop
  handler on Windows blocks it, and it gives little control over the look.
  No new dependency.
- Clicks without movement keep working (open / toggle / select).
- Escape or releasing outside a target cancels; nothing changes.
- Keyboard users keep "Move to…" (tree) — no keyboard dragging.

### Tree (`collection-tree.tsx`, `tree-drop.ts`)

- Draggable: requests and folders (not collections).
- Drop position from the pointer's height in the target row:
  - on a request row: upper half → before it, lower half → after it (a
    folder dropped there goes last among that parent's folders);
  - on a folder row: top 25 % before, bottom 25 % after (folders only;
    for a request these zones mean "into"), middle → into the folder
    (last);
  - on a collection row: into the collection (last).
- Not allowed (no indicator): a folder into itself or its descendants;
  a drop that would not change anything.
- The drop calls `moveItem({ kind, id, targetCollectionId, targetFolderId,
  index })`; `index` is the position in the target list of the moved kind
  (`tree-drop.ts` computes it, accounting for the item's own place when it
  moves within the same list). The target folder or collection is
  expanded. Errors show in the collections error line.
- Indicator: a 2 px accent line before / after the row (indented to its
  level), or an accent ring on a folder / collection for "into".

### Tabs (`tab-bar.tsx`, tabs store `moveTab(id, toIndex)`)

- Dragging a tab shows a line between tabs where it will land; dropping
  reorders `tabs` (persisted by the existing session save). The active tab
  stays active.

## Files expected to change

- `src/features/drag/use-pointer-drag.ts`, `drag-preview.tsx` (create,
  with tests)
- `src/features/collections/tree-drop.ts`, `tree-drag-context.ts` (create,
  with tests), `collection-tree.tsx` (+ test)
- `src/features/tabs/store.ts` (`moveTab`), `tab-bar.tsx` (+ tests)
- `docs/architecture/folder-structure.md`, this file; status of `0025`
  set to Done

## Constraints

- No new dependencies; no Rust, IPC, capability, or config changes.
- Clicks, context menus, rename, and the "…" menu keep working.
- Never log names or ids.

## Acceptance criteria

- [x] Tests cover: drop position and index computation (before / after /
      into, same list moving down / up, other parent, folder into its own
      subtree refused, no-op refused); drag threshold (a click stays a
      click), Escape cancels; tree drop calls `moveItem` and expands the
      target; tab reorder (left / right, active tab kept).
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [x] Manual check (user): reorder requests in a folder, move a request
      into another folder and collection, move a folder into another
      folder, try to drop a folder into itself, reorder tabs, restart and
      see the order kept.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Implementation notes

- `usePointerDrag` listens on `window` after a primary-button press; the
  click that follows a drag's release is swallowed by a one-shot capturing
  listener (removed on the next tick if no click comes).
- Rows carry `data-drop-target` (JSON of the `DropTarget`); the tree finds
  the row under the pointer with `document.elementFromPoint` and computes
  the zone and plan on every move and again on drop.
- `tree-drop.ts` `planDrop` returns `null` for a drop that changes nothing
  or is not allowed; no indicator is drawn then.
- Tabs carry `data-tab-index`; the gap under the pointer (left / right
  half) becomes `moveTab(id, toIndex)`; the session save persists the
  order.

