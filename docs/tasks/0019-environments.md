# 0019. Environments: manager, picker, and variable highlighting

- Status: In review
- Assigned agent: senior-implementer (React components, CodeMirror extension)
- Related ADRs: 0005, 0007, 0008, 0011
- Related docs: `docs/product/mvp.md` (Environments and variables),
  `docs/architecture/ipc-contracts.md#environments`,
  `docs/tasks/0005-environments.md`, `docs/tasks/0016-request-editor.md`

## Goal

Make environments usable from the UI: list, create, edit, and delete
environments and their variables, pick the active one, and see where
`{{variables}}` are used (highlighted, with a hover preview of the value,
secrets masked). The backend and the store exist since task 0005;
resolution stays in Rust (ADR-0007).

## Scope

In scope:
- Sidebar Environments section: the list with the active one marked,
  create, rename (through the editor), duplicate, delete.
- Environment editor dialog: name and a variables table (enabled, key,
  value, secret, remove), Save / Cancel.
- Active environment picker in the tab bar row.
- `{{variable}}` highlighting with hover previews in the URL field, the
  key/value tables, auth fields, and the body editors.

Out of scope:
- Global or collection variables (ADR-0007: not in the MVP).
- Environment import / export.
- Autocomplete of variable names while typing.
- OS credential store (ADR-0008: V2).
- Any Rust change.

## Specification

### Variable lookup (`features/environments/variables.ts`)

- `lookupVariable(name, environment | null)`:
  - no active environment → `{ status: "noEnvironment" }`;
  - an enabled variable with that key → `{ status: "resolved", value,
    secret }` (keys are unique per environment, ADR-0007 / task 0005);
  - else → `{ status: "unresolved", environmentName }`.
- `useActiveEnvironment()` hook (store selector).
- Preview text: resolved → the value (secret: `••••••`, never the value);
  unresolved → "Not defined in <name>"; no environment → "No active
  environment".

### Highlighting in single-line fields (`components/editor/variable-input.tsx`)

- `VariableInput`: an `<input>` with a mirror layer behind it that draws
  the same text with `{{name}}` tokens (from `lib/variables/tokenize.ts`)
  colored: resolved in the accent color, unresolved / no environment in
  amber. The input text is transparent where the mirror draws it; the
  caret and selection stay native. Horizontal scroll is kept in sync.
- Hovering a token shows a tooltip with `{{name}}` and the preview text
  (radix `Tooltip`). Tokens take pointer events only for hover; a
  mousedown on a token focuses the input and puts the caret at that point
  (the nearest token edge).
- Used by: the URL field, `CellInput` (params, headers, form fields,
  multipart text), auth fields. Fields without `{{` render as before.

### Highlighting in body editors (`components/editor/variables.ts`)

- A CodeMirror extension: a `ViewPlugin` that decorates `{{name}}` tokens
  (same tokenizer, same colors as classes) and a `hoverTooltip` with the
  same text as above. The lookup comes through a compartment, so switching
  the environment re-colors without rebuilding the editor.
- `CodeEditor` gains an optional `variables` prop (the lookup function);
  the request body editors pass it, the response viewer does not.

### Picker (`features/environments/environment-picker.tsx`)

- At the right end of the tab bar row: a menu button
  (`aria-label="Environment"`) showing the active name or "No environment".
- Items: "No environment", then every environment (radio items); choosing
  calls `setActive(id | null)`; a last item "Manage environments" opens the
  Environments sidebar section.
- A failed switch shows the store error (same place as other environment
  errors, see below).

### Sidebar section (`features/environments/environment-list.tsx`)

- Header: "Environments" and a "+" (`aria-label="New environment"`).
- Empty: "No environments yet." and a "New environment" button.
- Rows (`role="list"`): a dot marking the active environment, the name, the
  number of variables; clicking a row opens the editor. A "…" menu /
  right-click: Edit, Set active (or "Deactivate" for the active one),
  Duplicate, Delete.
- New environment: saved as "New environment" (or "New environment 2", …,
  the first free name), then the editor opens.
- Duplicate: saved as "<name> Copy" (first free name) with the variables
  copied (ids `null`).
- Delete: alert dialog "Delete <name>?" with "Its variables are deleted
  too."; deleting the active environment leaves none active.
- The store `error` shows under the header (`role="alert"`).

### Editor dialog (`features/environments/environment-editor.tsx`)

- Title "Edit environment"; fields: "Name"; the variables table:
  Enabled, Key, Value, a "Secret" toggle (lock icon), remove; a trailing
  row adds a variable (as the key/value table).
- Secret values are masked (`type="password"`) with a show / hide button
  per row; switching a row to secret masks it.
- Client-side checks before saving, shown on the field: empty name; empty
  or invalid key (`[A-Za-z0-9_.-]+`); duplicate key. Server errors
  (`validation` with `details.field`, `conflict` on the name) are mapped to
  the same fields when the field is known, else shown at the bottom.
- "Save" calls `save(environment)` with the edited copy (empty trailing
  rows dropped); "Cancel" discards. Closing with unsaved changes asks
  "Discard changes?".

## Files expected to change

- `src/features/environments/`: `variables.ts`, `environment-list.tsx`,
  `environment-editor.tsx`, `environment-picker.tsx`, `names.ts` (first
  free name) (create, with tests); `store.ts` (+ test) only if a helper is
  needed
- `src/components/editor/variable-input.tsx`, `variables.ts` (create, with
  tests); `code-editor.tsx` (+ test) (`variables` prop)
- `src/features/request-editor/key-value-table.tsx`, `multipart-table.tsx`,
  `auth-section.tsx`, `body-section.tsx`, `url-bar.tsx` (+ tests) (use the
  highlighting)
- `src/features/tabs/tab-bar.tsx` (+ test) (picker), `src/app/app-shell.tsx`
  (+ test) (sidebar section)
- `docs/architecture/folder-structure.md`, `docs/tasks/0019-environments.md`;
  status of `0018` set to Done

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies; no Rust or capability changes.
- Resolution stays in Rust; the frontend only highlights and previews.
- Secret values are never shown unless the user reveals them in the
  editor; tooltips never show them. Never log values.
- Accessible names on every control.

## Acceptance criteria

- [x] Tests cover:
  - `lookupVariable` and preview text (resolved, secret masked, disabled
    variable unresolved, unresolved, no environment);
  - `VariableInput`: tokens colored by status, plain text without `{{`,
    hover tooltip text, typing still updates the value;
  - CodeMirror extension: decorations by status, tooltip text, re-color on
    environment change;
  - picker: shows the active name, switches, "No environment", opens
    the section;
  - list: empty state, rows with the active marker, new (free name, editor
    opens), duplicate, delete with confirmation, set active / deactivate;
  - editor: add / edit / remove variables, secret masking and reveal,
    client validation, server error mapping, save, cancel, discard prompt.
- [x] `pnpm typecheck && pnpm lint && pnpm test` pass; Rust checks still
      pass (no Rust changes).
- [ ] Manual check (user): in `pnpm tauri dev`, create "Local" with
      `baseUrl = https://httpbin.org` and a secret `token`, use
      `{{baseUrl}}/anything` and `Bearer {{token}}`, hover both, send, and
      switch environments to see the colors change.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- The frontend tokenizer only highlights; what is sent is decided by Rust.
- Tooltips must never contain secret values.
- The mirror layer must match the input's font, padding, and scroll, or
  the colors drift from the text.

## Implementation notes

- The resolver reaches fields through `VariablesContext`
  (`components/editor/variables.ts`); `app-shell.tsx` provides it around the
  active tab only, so the environment editor and the response viewer are
  not highlighted. `useVariableResolver()` makes a new resolver only when the
  active environment changes.
- `VariableInput` draws the mirror on top of the input with
  `pointer-events: none` except on tokens (for the hover tooltip). Password
  fields are never mirrored, so a masked auth value stays masked.
- The CodeMirror extension decorates the visible lines only and is swapped
  through a compartment when the resolver changes.
- The editor's client checks and the mapping of server errors live in
  `editor-errors.ts` (a file added beside the listed ones). The store gained
  `clearError()`, so an error shown on the editor's fields is not shown
  again in the list.
- A failed switch in the picker opens the Environments section, where the
  store error is shown.
- Fixes after the user's check: the variables table scrolls with its
  scrollbar in the dialog's padding, so it no longer covers the remove
  buttons; `src/index.css` gives every scroll area thin, theme-colored
  scrollbars (`scrollbar-width` / `scrollbar-color`) for Windows and Linux,
  where the OS draws classic ones.
