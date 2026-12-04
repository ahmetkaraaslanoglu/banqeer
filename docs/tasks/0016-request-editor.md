# 0016. Request editor: params, headers, body, auth

- Status: In review
- Assigned agent: senior-implementer (React components, CodeMirror, URL sync)
- Related ADRs: 0003, 0005, 0007, 0011, 0013
- Related docs: `docs/product/mvp.md` (Requests),
  `docs/architecture/ipc-contracts.md` (`RequestDraft`),
  `docs/tasks/0014-app-shell.md`

## Goal

Let the user edit every part of a request draft under the URL bar: query
params kept in sync with the URL, headers (with the headers Banqeer adds
shown read-only), every MVP body type, and request auth. After this task a
request can be fully built and sent from the UI.

## Scope

In scope:
- Editor sections under the URL bar: Params, Headers, Body, Auth (radix
  `Tabs`), each label with a count of active rows where it makes sense.
- Params ↔ URL two-way sync.
- A shared key/value table for params, headers, and form fields.
- Body editors: none, JSON, raw (content type), form-urlencoded, multipart
  (text and file parts), binary (one file); files chosen with the native
  open dialog.
- Auth forms: No Auth, Basic, Bearer, API Key (header or query).
- `CodeEditor` becomes a controlled editor with language support and
  colors from the theme variables (light and dark).
- Layout: request editor above, response summary below (a fixed split).

Out of scope (later tasks):
- Response viewer (CodeMirror response body, response headers, save / show
  in folder), a resizable split.
- `{{variable}}` highlighting and hover previews (environments task).
- Bulk edit of key/value rows, drag reordering, JSON prettify / validation.
- Save / save as UI, collections sidebar.
- Any Rust change.

## Specification

### Layout (`request-editor.tsx`)

- `RequestEditor({ tabId })` renders the section tabs (`role="tablist"`,
  `aria-label="Request sections"`): "Params", "Headers", "Body", "Auth".
  Params and Headers show the number of enabled rows with a key; Body shows
  the body type when it is not none; Auth shows the auth type when it is
  not none. The selected section is kept per tab in memory (component
  state keyed by tab id is enough; not persisted).
- Every edit calls `updateDraft(tabId, nextDraft)` with a new draft object
  (no mutation).
- The main area of `app-shell` becomes: URL bar, request editor (top half,
  scrolls on its own), response summary (bottom half).
- Compact style as in 0014: 28 px rows, `text-xs`, mono font for keys,
  values, and bodies; our own menus, no native `<select>`.

### Key/value table (`key-value-table.tsx`)

- Props: `rows: KeyValue[]`, `onChange(rows)`, `label` (for accessible
  names, e.g. "Param", "Header", "Field"), optional `keyPlaceholder` /
  `valuePlaceholder`.
- Each row: an "Enabled" checkbox, key input, value input, and a remove
  button (`aria-label="Remove <label> <n>"`). Inputs are named
  `"<label> <n> key"` / `"<label> <n> value"` (1-based).
- A trailing empty row (not part of `rows`) for adding: typing in its key
  or value appends a new enabled row and keeps focus in the same field.
- Inputs have spell check off.

### Params ↔ URL sync (`url-sync.ts`, URL bar, params section)

The draft rule stays: `draft.url` has no query string; `params` are the
source of truth; Rust appends active params (`build_url`). Values are raw:
the app never decodes them; Rust keeps valid `%XX` sequences and encodes
the rest (the same convention as cURL import).

- `formatUrl(draft): string` (what the URL field shows): `draft.url` split
  at the first `#`; then `?` (or `&` if the base already has a `?`) and the
  active params (enabled, key or value not empty, as Rust's `active_rows`)
  as `key=value` (just `key` when the value is empty), joined by `&`;
  then the fragment. In keys and values `&` and `#` are shown as `%26` and
  `%23`, and `=` in keys as `%3D`, so the text parses back to the same
  rows (Rust would send the same bytes).
- `parseUrl(text): { url, query: KeyValue[] }`: splits at the first `#`
  (fragment kept on `url`) and the first `?` before it; the query is split
  on `&`, each part on its first `=`; empty parts are skipped; rows are
  enabled. Nothing is decoded or trimmed.
- `mergeParams(existing, parsed): KeyValue[]`: disabled rows (and empty
  enabled rows) stay where they are; the active rows' positions are filled
  with the parsed rows in order; extra parsed rows are appended; surplus
  active rows are removed. This keeps disabled params when the URL is
  edited.
- URL field: shows a local text while the user types. On each change it
  calls `updateDraft` with `{ url, params: mergeParams(params, query) }`.
  The field shows the local text as long as it parses to the current draft
  (so typing `a=` is not rewritten to `a`); otherwise (the params table
  or another tab changed the draft) it shows `formatUrl(draft)`.
- Params section: the key/value table on `draft.params` ("Param"); edits
  show in the URL at once.
- An old draft whose `url` still has a query string is shown as is
  (`formatUrl` appends with `&`); the first URL edit moves that query into
  params.

### Headers section (`headers-section.tsx`, `auto-headers.ts`)

- The key/value table on `draft.headers` ("Header").
- Below it, "Added by Banqeer" rows, read-only and dimmed, computed by
  `autoHeaders(draft, appVersion)` from the same rules as Rust
  (`build.rs`, `client.rs`, `auth.rs`):
  - `User-Agent: Banqeer/<version>` unless an enabled manual header has the
    same name (case-insensitive). The version comes from `app_info`
    (cached once in a small hook; hidden if it fails: "Banqeer").
  - `Accept: */*` and `Accept-Encoding: gzip, br, deflate` (reqwest
    defaults) unless overridden by a manual header.
  - `Content-Type` from the body unless a manual header sets it: JSON
    `application/json`, form `application/x-www-form-urlencoded`, binary
    `application/octet-stream`, raw its trimmed content type (none if
    empty); multipart always `multipart/form-data; boundary=…` (Rust
    removes a manual one).
  - The auth header: Basic / Bearer → `Authorization`, API Key in header →
    the key name. The value is never shown, only "Basic …" / "Bearer …" /
    "from Auth". Auth wins over a manual header with the same name.
- A manual row overridden by auth or by multipart gets a small note
  ("Replaced by Auth" / "Replaced by the multipart boundary").

### Body section (`body-section.tsx`)

- A body type menu (`aria-label="Body type"`, radix `DropdownMenu` radio
  items): None, JSON, Raw, Form URL Encoded, Multipart Form, Binary.
  Switching keeps the text between JSON and Raw; any other switch starts
  from the new type's empty value (`{ text: "" }`, `contentType:
  "text/plain"`, `fields: []`, `parts: []`, `filePath: null`).
- None: "This request has no body."
- JSON: `CodeEditor` with the JSON language (`aria-label="Body"`).
- Raw: a content type field (`aria-label="Content type"`, free text, with
  a menu of presets: `text/plain`, `application/xml`, `text/html`,
  `application/javascript`, `text/csv`) and a `CodeEditor` whose language
  follows the content type (xml / html, else plain).
- Form URL Encoded: the key/value table on `fields` ("Field").
- Multipart: rows with Enabled, key, a kind switch (Text / File), then a
  value input (text) or a "Choose file" button showing the file name
  (full path as `title`); remove button. A trailing add row as in the
  key/value table (adds a text part).
- Binary: "Choose file" and, once chosen, the file name, full path, and
  "Clear" (sets `filePath: null`).
- `pickFile()` (`pick-file.ts`): `open({ multiple: false, directory: false })`
  from `@tauri-apps/plugin-dialog`; returns the path or `null` on cancel.

### Auth section (`auth-section.tsx`)

- An auth type menu (`aria-label="Auth type"`): No Auth, Basic, Bearer
  Token, API Key. Switching starts from the new type's empty value.
- Basic: "Username", "Password" (password input with a show / hide
  toggle). Bearer: "Token" (same masking). API Key: "Key", "Value"
  (masked), "Add to" menu: Header / Query params.
- A note under the form: "Sent as the <header name> header" or "Added as
  the last query parameter".

### Code editor (`components/editor/code-editor.tsx`)

- Props: `value`, `onChange(value)`, `language?: "json" | "xml" | "html" |
  "text"`, `ariaLabel`, `readOnly?`, `className`.
- One `EditorView` per mount; a new `value` from outside (another tab, a
  type switch) replaces the document only when it differs from the
  editor's text, so typing does not move the cursor. The language is
  swapped with a `Compartment`.
- Line numbers, active line, bracket matching, history, default keymap,
  syntax highlighting; colors from CSS variables, so light and dark
  themes work without a rebuild. Mono font, 12 px.
- The response viewer task reuses it with `readOnly`.

## Files expected to change

- `src/features/request-editor/`: `request-editor.tsx`,
  `key-value-table.tsx`, `url-sync.ts`, `headers-section.tsx`,
  `auto-headers.ts`, `body-section.tsx`, `multipart-table.tsx`,
  `auth-section.tsx`, `pick-file.ts` (create, with tests);
  `url-bar.tsx` (+ test) (modify)
- `src/components/editor/code-editor.tsx` (+ test)
- `src/app/app-shell.tsx` (+ test), possibly a small `use-app-info.ts`
  hook shared with the sidebar version
- `docs/architecture/folder-structure.md`,
  `docs/tasks/0016-request-editor.md`; status of `0015` set to Done

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies (radix-ui Tabs and DropdownMenu, CodeMirror language
  packages, the dialog plugin are installed); no Rust or capability changes
  (`dialog:allow-open` is granted).
- Must not change: `RequestDraft` shape, IPC contracts, accepted ADRs.
- Components call store actions; no IPC except the existing `getAppInfo`
  and the dialog plugin.
- Never log drafts, URLs, auth values, or file paths. Secret fields are
  masked by default.
- Accessible names on every control (tests query by role and name).

## Acceptance criteria

- [x] Tests cover:
  - `url-sync`: format (active rows only, empty value, `&`/`#`/`=`
    escaping, fragment, base that already has `?`), parse (fragment,
    empty parts, no `=`, no decoding), merge keeps disabled rows in place,
    round trip `parseUrl(formatUrl(d))`;
  - URL bar: typing `?a=1&b` fills params, typing `a=` is not rewritten,
    a params table edit updates the URL field;
  - key/value table: add via trailing row, edit, toggle, remove;
  - `autoHeaders`: user agent / content type per body / auth rules,
    overrides, multipart note, values never shown;
  - body: type switch (JSON ↔ Raw keeps text), raw content type presets,
    form fields, multipart text and file (mocked `pickFile`), binary
    choose and clear, cancel keeps the draft;
  - auth: each type, masking toggle, API key "Add to";
  - section labels and counts; code editor value / onChange / external
    value update.
- [x] `pnpm typecheck && pnpm lint && pnpm test` pass; Rust checks still
      pass (no Rust changes).
- [ ] Manual check (user): in `pnpm tauri dev`, build a POST with params,
      headers, a JSON body and Bearer auth; send it to
      `https://httpbin.org/anything` and see everything echoed; try
      multipart with a file and the dark theme.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- URL sync never decodes: `?q=a%20b` stays `a%20b` in the table and is sent
  as is. A literal `+` is sent as `%2B` (existing Rust rule, unchanged).
- The read-only header list must match what Rust sends; secrets are not
  shown there.
- The code editor must not reset the cursor while typing.

## Implementation notes

- Syntax colors: `@lezer/highlight` is not a direct dependency, so
  `components/editor/highlight.ts` reuses the tags of CodeMirror's default
  style and maps each default color to a `--syntax-*` CSS variable
  (`src/index.css`, light and dark). Plain `propertyName` (JSON keys,
  attribute names) is colored too.
- The code editor marks prop-driven changes with an annotation so they are
  not reported back through `onChange`.
- Key/value rows are keyed by index; the trailing add row becomes the new
  row in place, so focus stays in the field being typed in.
- Shared pieces: `option-menu.tsx` (the compact radix menu used for body
  type, auth type, API key place, multipart kind) and `body-types.ts`
  (labels, `switchBody`, `emptyAuth`, `rawLanguage`).
- `app/use-app-info.ts` replaces the sidebar's own `app_info` effect; the
  headers section uses it for the `User-Agent` version.
- The URL bar is keyed by tab id in `app-shell.tsx`, so typed text never
  leaks between tabs.
- The binary "Clear" button is labelled "Clear file".
- `src/index.css` gained the `--syntax-*` variables (outside the list).
- Revision after the user's first look:
  - Row checkboxes are our own (`role="checkbox"` buttons with a check
    icon) instead of the native checkbox.
  - The headers Banqeer adds are no longer a separate "Added by Banqeer"
    section: they are the first rows of the headers table, read-only with
    a lock icon (`aria-label="Added by Banqeer"`), no toggle or remove.
  - Choosing JSON with an empty text starts the body as `{}`.
  - The raw content type field highlights only while its input has focus
    (not while focus is back on the presets button after the menu closes).
- Second revision (user feedback):
  - Tab in the editor drew two carets in WebKit: the editor now draws its
    own cursor and selection (`drawSelection`), with a 2-space indent unit.
  - JSON editors pair `{ [ ( "` as you type (`components/editor/auto-close.ts`,
    a small stand-in for `@codemirror/autocomplete`, not a dependency):
    cursor between the pair, typing the closer steps over it, Backspace in
    an empty pair removes both; Enter between braces opens the block.
  - A new JSON body starts as `{`, an indented empty line, an empty line,
    `}` (`EMPTY_JSON`).
