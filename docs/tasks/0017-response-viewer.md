# 0017. Response viewer

- Status: In review
- Assigned agent: senior-implementer (React components, CodeMirror, store wiring)
- Related ADRs: 0003, 0006, 0008, 0011, 0013
- Related docs: `docs/product/mvp.md` (Responses),
  `docs/architecture/ipc-contracts.md` (`HttpResponse`, `response_save_body`,
  `response_reveal_saved_file`), `docs/tasks/0011-response-save.md`,
  `docs/tasks/0014-app-shell.md`, `docs/tasks/0016-request-editor.md`

## Goal

Replace the temporary response summary with the real response viewer: a
highlighted, read-only body (pretty JSON or raw), the response headers,
copy, save to a file and "Show in Folder", and a draggable split between
the request editor and the response. This completes the MVP's Responses
section in the UI.

## Scope

In scope:
- `features/response-viewer/response-viewer.tsx` (replaces
  `response-summary.tsx`): states, status line, sections, actions.
- Body section: read-only `CodeEditor`, Pretty / Raw switch, truncated and
  binary bodies.
- Headers section: read-only table of response headers.
- Actions: Copy body, Save to file, Show in Folder (store actions from
  task 0010/0011).
- A resizable vertical split between request editor and response
  (`app/split-pane.tsx`), kept in memory for the session.
- Shared content type → editor language helper (moved out of
  `request-editor/body-types.ts`).

Out of scope (later tasks):
- Rendering HTML or images (the MVP shows HTML as text, never rendered).
- Search inside the body, folding, JSON path filters.
- Response history list, timing breakdown, cookies view.
- Persisting the split size across restarts.
- Any Rust change.

## Specification

### Layout and states (`response-viewer.tsx`)

- `ResponseViewer({ tabId })`, `<section aria-label="Response">`, reads
  `selectTabExecution`:
  - `idle` with no response: "Send a request to see the response here."
  - `sending`: a thin "Sending…" bar; the previous response stays below,
    dimmed.
  - `cancelled`: "Request cancelled" above the kept response.
  - `error`: the error message (`role="alert"`).
- With a response:
  - a status line: status code and text (colored as before), time, size,
    "TLS verification is off" and "Unresolved variables: a, b" warnings
    (as in 0014);
  - section tabs (radix `Tabs`, `aria-label="Response sections"`): "Body"
    and "Headers" with the header count; the open section is kept per tab
    in memory;
  - actions at the right of the tab row: "Copy" (body), "Save to file",
    and, once saved, "Show in Folder".

### Body section

- Text body:
  - a Pretty / Raw switch (two small toggle buttons,
    `aria-label="Body view"`), shown only when the body is JSON;
  - JSON is detected from the content type (`application/json`, `*+json`)
    or, without a content type, when the text parses as JSON;
  - Pretty: `JSON.stringify(JSON.parse(text), null, 2)`; if parsing fails
    (or the preview is truncated) the raw text is shown and the switch is
    hidden;
  - the text is shown in `CodeEditor` with `readOnly`, `ariaLabel="Response
    body"`, the language from the content type (json / xml / html / text;
    HTML is highlighted as text, never rendered);
  - `truncated`: a notice "Preview truncated at 2 MB. Save to file to get
    the full body.".
- Binary body: "Binary body (size), not shown." and a "Save to file" hint;
  no editor.
- Empty body (`text === ""`): "This response has no body."

### Headers section

- A read-only two-column table (`aria-label="Response headers"`), in the
  order received, duplicates as separate rows; keys and values in mono,
  values selectable and wrapped.
- No headers: "No headers."

### Actions

- Copy: copies the shown text (pretty or raw) with
  `navigator.clipboard.writeText`; the button shows "Copied" for 1.5 s.
  Hidden for binary bodies. A failure shows "Could not copy." The
  truncated preview copies only the preview (the notice says so).
- Save to file: `saveResponseBody(tabId)`; while it runs the button is
  disabled. Cancel in the dialog does nothing. A failure shows the store's
  error message (`role="alert"`, e.g. "send the request again" for an
  expired body) under the status line.
- Show in Folder: shown when `savedPath` is set (title = the path),
  calls `revealSavedResponse(tabId)`; a failure shows the error the same
  way.
- These buttons are disabled while sending.

### Split (`app/split-pane.tsx`)

- `SplitPane({ top, bottom })`: two panes and a 6 px drag handle between
  them (`role="separator"`, `aria-orientation="horizontal"`,
  `aria-label="Resize response"`, `aria-valuenow` in percent).
- The top pane's share is a fraction between 0.2 and 0.8 (default 0.5),
  stored in the navigation store (`editorShare`, memory only).
- Dragging with the pointer (pointer capture) changes it; ArrowUp /
  ArrowDown move it by 5 %; double-click resets to 50 %.

### Editor language helper

- `src/components/editor/languages.ts`: `languageForContentType(type)`
  (the former `rawLanguage`) used by the raw request body and the response
  body; `isJsonContentType(type)`.

## Files expected to change

- `src/features/response-viewer/response-viewer.tsx`,
  `response-body.tsx`, `response-headers.tsx`, `response-actions.tsx`,
  `pretty.ts` (create, with tests); `response-summary.tsx` and its test
  (delete); `status-style.ts` (keep)
- `src/app/split-pane.tsx` (+ test), `src/app/navigation.ts` (+ test),
  `src/app/app-shell.tsx` (+ test)
- `src/components/editor/languages.ts` (+ test, create),
  `src/features/request-editor/body-types.ts`, `body-section.tsx` and
  tests (use the moved helper)
- `docs/architecture/folder-structure.md`,
  `docs/tasks/0017-response-viewer.md`; status of `0016` set to Done

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies (CodeMirror packages and radix-ui are installed;
  clipboard through the web API); no Rust or capability changes.
- Components call store actions; no IPC from components.
- Never log responses, headers, or saved paths.
- Accessible names on every control.

## Acceptance criteria

- [x] Tests cover:
  - states: idle, sending (dimmed previous response), cancelled, error;
  - status line: colors, time, size, TLS and unresolved warnings;
  - body: pretty JSON, Raw switch, invalid JSON shown raw without the
    switch, JSON detected without a content type, XML / HTML language,
    truncated notice, binary, empty body;
  - headers: order, duplicates, empty, count in the tab label;
  - actions: copy (and "Copied"), copy failure, save (dialog cancelled,
    success shows Show in Folder, failure shows the error), reveal,
    disabled while sending;
  - split: keyboard, double-click reset, clamping, separator values;
  - `languageForContentType`, `isJsonContentType`, `prettyJson`.
- [x] `pnpm typecheck && pnpm lint && pnpm test` pass; Rust checks still
      pass (no Rust changes).
- [ ] Manual check (user): in `pnpm tauri dev`, send to
      `https://httpbin.org/json` (pretty JSON, switch to Raw),
      `https://httpbin.org/html` (HTML as text), `https://httpbin.org/image/png`
      (binary), check headers, copy, save, Show in Folder, drag the split,
      dark theme.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- HTML must never be rendered (text in CodeMirror only).
- Pretty printing runs on the preview only (at most 2 MiB).
- The clipboard is the web API; if the Tauri webview refuses it, the
  failure message shows and a clipboard plugin would need a new ADR /
  dependency approval.

## Implementation notes

- The Pretty / Raw switch sits in the response tab row next to the
  actions (only on the Body section, only when a pretty view exists).
- Copy is a text button ("Copy" / "Copied"), as are "Save to file" and
  "Show in Folder"; all are disabled while sending.
- Save clears the store's `error` before calling `saveResponseBody`, so a
  `null` result without an error is a cancelled dialog. Action errors are
  tied to the response's `executionId` and disappear with a new response.
- The split also supports Home / End (20 % / 80 %).
- `rawLanguage` moved to `components/editor/languages.ts` as
  `languageForContentType` (tests moved too).
- `navigation.test` from the file list is covered by `split-pane.test.tsx`
  (`clampShare` and the store share).
