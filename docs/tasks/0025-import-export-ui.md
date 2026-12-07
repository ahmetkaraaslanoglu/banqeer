# 0025. cURL and collection import / export UI

- Status: In review
- Assigned agent: senior-implementer (menus, dialogs, store actions)
- Related ADRs: 0007, 0008, 0010
- Related docs: `docs/product/mvp.md` (Import and export),
  `docs/architecture/ipc-contracts.md#import-and-export`,
  `docs/tasks/0012-curl.md`, `docs/tasks/0013-collection-files.md`

## Goal

Make the existing cURL and collection file commands usable from the UI:
paste or import a cURL command, copy a request as cURL, and export / import
collections, with the secret warnings ADR-0008 asks for.

## Scope

In scope:
- cURL paste into the URL field; an "Import cURL…" dialog.
- "Copy as cURL" (as written, or with resolved values) next to Send.
- Collection "Export…" (row menu) and "Import collection…" (Collections
  header menu and empty state).
- Short status messages for results and cURL warnings.

Out of scope:
- Any Rust or IPC change; Postman / Insomnia / OpenAPI / HAR import;
  environment export (ADR-0010).

## Specification

### cURL paste (`url-bar.tsx`)

- Pasting text that starts with `curl ` (after trimming) into the URL field
  does not insert it: the tab's draft is replaced by the imported draft
  (method, URL, params, headers, body, auth) through a new tabs store
  action `applyCurl(tabId, command)`. The tab stays the same (a linked tab
  becomes dirty). A parse error or the cURL warnings show in a notice under
  the URL bar ("Imported from cURL. Ignored: -L, --compressed.") with a
  dismiss button.

### Import cURL dialog (`features/import-export/curl-import-dialog.tsx`)

- Opened from the Collections header "+" menu ("Import cURL…"): a dialog
  with a monospace textarea (`aria-label="cURL command"`), "Cancel" /
  "Import". Import calls `openFromCurl` (new tab); a parse error stays in
  the dialog; warnings show in the new tab's notice.

### Copy as cURL (`features/import-export/copy-curl-menu.tsx`)

- A "</>" icon button left of Send (`aria-label="Copy as cURL"`, `Hint`)
  opening a menu:
  - "Copy as cURL" — variables kept as `{{name}}`;
  - "Copy with values" — resolved with the active environment (disabled
    without one). If the request uses a variable that is secret in the
    active environment or its group, an alert asks first ("Copy with secret
    values?" — "The command will contain the values of: token, password.
    Anyone who sees it can use them." — Cancel / "Copy").
- Copies with `exportTabAsCurl`; shows "Copied" briefly; a failure shows in
  the notice.
- Secret detection (`secret-variables.ts`): the variable names in the URL,
  params, headers, body text / fields, and auth (tokenizer), looked up in
  the active environment then its group; only names (never values) are
  shown.

### Collections (`collection-tree.tsx`)

- Header "+" becomes a menu: "New collection", "Import collection…",
  "Import cURL…". The empty state adds an "Import collection" button.
- Collection row menu gains "Export…": an alert first ("Export <name>?" —
  "The file includes auth values such as tokens and passwords as they are
  stored. Variables stay as {{name}}; environments are not exported." —
  Cancel / "Export"), then the save dialog (`exportCollection`).
- Results under the header (`role="status"`, dismissible): "Exported to
  <file name>." / "Imported <collection name>." (the new collection is
  expanded); errors use the existing collections error line.

## Files expected to change

- `src/features/import-export/`: `curl-import-dialog.tsx`,
  `copy-curl-menu.tsx`, `secret-variables.ts`, `import-export-state.ts`
  (dialog / notice state), `curl-text.ts`, `tab-notice.tsx`,
  `collections-notice.tsx`, `collection-files.ts`,
  `export-collection-dialog.tsx` (create, with tests)
- `src/features/collections/collections-add-menu.tsx` (create)
- `src/features/tabs/store.ts` (`applyCurl`, + test)
- `src/features/request-editor/url-bar.tsx` (+ test)
- `src/features/collections/collection-tree.tsx` (+ test)
- `src/app/app-shell.tsx` (dialog mount, if needed)
- `docs/architecture/folder-structure.md`, this file; status of `0024` set
  to Done

## Constraints

- No new dependencies; no Rust, IPC, or capability changes.
- Secret values never appear in dialogs, notices, or logs (names only).
- Our own menus and dialogs; quick `Hint` tooltips.

## Acceptance criteria

- [x] Tests cover: paste detection (cURL vs. plain text), `applyCurl`
      (draft replaced, warnings, parse error), import dialog (import, error
      kept, cancel), copy menu (as written, with values, disabled without
      an environment, secret confirmation with names only, copied state),
      secret detection (environment and group, every draft part), export
      confirmation and result message, import from menu and empty state.
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [x] Manual check (user): paste a cURL from a browser's "Copy as cURL"
      into the URL field; import one with the dialog; copy a request as
      cURL both ways and run it in a terminal; export a collection and
      import it back.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Implementation notes

- `applyCurl` replaces the draft through `updateDraft`, so a linked tab
  becomes dirty and the URL field shows the new URL (its typed text is
  cleared). Parse errors move from the tabs error bar to the tab's notice.
- The Collections header "+" (`aria-label="Add"`) is now a menu; the empty
  state keeps "New collection" and adds "Import collection".
- The import dialog switches to the Collections section after opening the
  new tab, so the requests are shown.
- Secret detection reads only enabled rows and parts, as Rust resolves
  them; the dialog lists variable names, never values.
- Fix after the user's check ("Could not copy."): WebKit allows a
  clipboard write only within the click; `exportTabAsCurl` is an IPC call,
  and the write after its `await` was refused. The menu now builds both
  commands when it opens, and the item (or the secret dialog's "Copy")
  writes the prepared text synchronously; if a command is not ready yet it
  is built then (best effort).

