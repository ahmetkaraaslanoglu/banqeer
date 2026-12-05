# 0022. UI polish: folding, empty states, copy, tooltips, menu fix

- Status: In review
- Assigned agent: senior-implementer (CodeMirror extension, React)
- Related ADRs: 0011
- Related docs: `docs/tasks/0016-request-editor.md`,
  `docs/tasks/0017-response-viewer.md`, `docs/tasks/0018-collections-sidebar.md`

## Goal

UI fixes the user asked for after tasks 0019–0021: fold long JSON, HTML,
and XML bodies; better empty states; Copy for the active response tab;
quick tooltips everywhere; and a menu click bug in the collections tree.

## Scope

In scope:
- Code folding in `CodeEditor` (`folding` prop): a gutter arrow on every
  foldable line (JSON `{}` / `[]`, HTML and XML elements, from the language
  packages), a pill placeholder ("⋯ N items" for JSON arrays, "⋯ N lines"
  otherwise), fold keys (Cmd+Alt+[ / ] on macOS,
  Ctrl+Shift+[ / ] elsewhere). Used by the response viewer and the request
  body editor; no effect on plain text.
- Response toolbar: "Collapse all" (folds the blocks under the top level,
  so `[ {…}, {…} ]` stays readable) and "Expand all", for JSON, HTML, XML.
- Collections tree: a click on a row's menu item no longer also toggles or
  opens the row (React portal bubbling; same fix as the environments tree
  and the history list).
- Empty Collections section: a full-width "New collection" button and a
  short hint (as the environments empty state).
- Main area with no open tab (`app/empty-tab.tsx`): icon, "No open
  requests", "New request", shortcuts to the Collections and History
  sections, and the Send / Save keys for the platform
  (`lib/utils/shortcut.ts`: ⌘ on macOS, Ctrl elsewhere).
- Response Copy follows the active tab: Body copies the shown text,
  Headers copies `key: value` lines; save actions only on Body.
- Quick tooltips (`components/ui/hint.tsx`) replace every native `title`.

Out of scope:
- Folding in the Raw view's plain text, persisting folds, new dependencies
  (folding is part of `@codemirror/language`).

## Files expected to change

- `src/components/editor/folding.ts` (create, + test), `code-editor.tsx`
- `src/features/response-viewer/response-viewer.tsx`, `response-body.tsx`,
  `response-actions.tsx`, `pretty.ts` (+ test)
- `src/features/request-editor/body-section.tsx`
- `src/features/collections/collection-tree.tsx` (+ test)
- `src/app/empty-tab.tsx` (create), `src/app/app-shell.tsx` (+ test)
- `src/lib/utils/shortcut.ts`, `src/components/ui/hint.tsx` (create, with
  tests)
- Tooltips: `tab-bar.tsx`, `collection-tree.tsx`, `environment-tree.tsx`,
  `environment-list.tsx`, `environment-picker.tsx`, `environment-editor.tsx`,
  `response-headers.tsx`, `url-bar.tsx`, `body-section.tsx`,
  `multipart-table.tsx`, `key-value-table.tsx`, `history-list.tsx`
- `docs/architecture/folder-structure.md`, this file; status of `0021` set
  to Done

## Acceptance criteria

- [x] Tests cover: fold arrows only with `folding` and a non-text language,
      collapse / expand all (JSON children, HTML elements, a 300-item
      array, nothing to fold), pill labels (items / lines), toolbar buttons
      only for foldable bodies, Copy per tab and hidden save actions on
      Headers, collections menu clicks not toggling or opening rows,
      empty-state shortcuts, platform key labels, `Hint` (content, empty,
      truncated-only, props passed to the trigger, outer menu state kept).
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [x] Manual check (user): fold and unfold a long JSON and an HTML
      response, collapse / expand all, fold a JSON request body, check the
      empty states and the collections menus.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Implementation notes

- `foldChildren` parses the whole document first (`forceParsing`, 1 s
  budget; `ensureSyntaxTree` alone left the state's tree at the visible
  part, so Collapse all only folded the first items of a long array) and
  folds every foldable range inside a top-level block that is not inside
  an already folded one.
- Open arrows are always visible but faint (brighter on gutter hover);
  closed arrows are full color.
- After the user's check: the arrows are 14 px SVG chevrons (rotated when
  folded) with a hover background, and a folded block shows a pill in the
  theme's colors instead of CodeMirror's default box: "⋯ N items" for a
  JSON array (counted from the syntax tree), "⋯ N lines" for objects and
  HTML / XML elements.
- After the user's check: Copy follows the active response tab. On Headers
  it copies `key: value` lines in order (`formatHeaders` in `pretty.ts`)
  and Save to file / Show in Folder are hidden (they save the body); on
  Body it copies the shown text as before. The tooltip says which.
- Every native `title` tooltip in the app became `components/ui/hint.tsx`
  (radix Tooltip, 150 ms; the native delay cannot be changed): response
  toolbar, tab bar, sidebar "+" and Clear history buttons, environment
  picker, Send (with the platform key), lock icons, variable editor
  toggles, file names. Row names (tabs, trees, header keys, file paths)
  use `whenTruncated` (only when cut off, 400 ms); history rows show URL
  and time after 500 ms. `Hint` passes extra props and its ref to the
  trigger, so it can sit inside a context-menu trigger; for menu and
  popover triggers the menu trigger stays outside (`asChild`), so its
  `data-state="open"` is kept. Fold arrows and pills dropped their native
  titles.

