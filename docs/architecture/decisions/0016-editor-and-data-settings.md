# 0016. Editor and data settings

- Status: Accepted
- Date: 2026-12-07

## Context

The user approved (2026-12-07) two more settings pages: Editor (font size,
tab width, word wrap, automatic Pretty view, auto-closing brackets) and
Data (history limit, data folder, clear history, reset all data).
ADR-0013 defines `UiSettings { theme }`; ADR-0009 fixes history at the
newest 500 entries. Both need to change.

## Decision

- **Editor settings** join `UiSettings` as `editor: EditorSettings`
  (`fontSize` 11 | 12 | 13 | 14 | 16, default 12; `tabSize` 2 | 4, default
  2; `wordWrap` default `false`; `autoPretty` default `true`;
  `autoCloseBrackets` default `true`). Stored in `app_settings` under
  `ui.editor.*`; a missing or invalid value falls back to its default.
  Rust only stores them; the webview applies them to CodeMirror.
- **Data settings:** `DataSettings { historyLimit }` with `historyLimit`
  in 0 | 100 | 500 | 1000 (default 500; 0 = do not record history), key
  `history.limit`, commands `data_settings_get` / `data_settings_update`.
  Lowering the limit prunes the oldest entries at once; `http_execute`
  reads the limit when it records (0 → no entry, `historyEntryId: null`).
  This replaces ADR-0009's fixed 500.
- **Data folder:** `data_location() -> { dataDir: string }` and
  `data_reveal()` (opens the folder in the file manager from Rust, like
  `response_reveal_saved_file`; no opener permission for the webview).
- **Reset all data:** `data_reset()` deletes every collection, environment
  group, environment, history entry, and the tab session in one
  transaction; settings (HTTP, UI, data) are kept. The webview confirms
  first, then reloads its stores.

## Alternatives considered

- **Editor settings in `localStorage`:** no IPC change, but a second store
  next to SQLite (ADR-0009).
- **History limit as free number:** more flexible; fixed choices keep the
  UI calm (user preference) and the behavior predictable.
- **Reset deleting the database file:** simplest, but needs an app
  restart and also drops settings.

## Consequences

- `UiSettings` and its fixture change; new `DataSettings` type, five new
  commands, a fixture.
- ADR-0009 (history limit) and ADR-0013 (`UiSettings` shape) are amended.
