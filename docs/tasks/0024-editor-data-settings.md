# 0024. Editor and Data settings pages

- Status: In review
- Assigned agent: senior-implementer (Rust settings and commands, CodeMirror)
- Related ADRs: 0008, 0009, 0013, 0016
- Related docs: `docs/product/mvp.md` (Settings),
  `docs/architecture/ipc-contracts.md#settings`, `docs/tasks/0023-settings-screen.md`

## Goal

Two more settings pages, one calm row per setting: Editor (how code
editors look and behave) and Data (history limit, data folder, clearing
and resetting local data).

## Scope

In scope:
- Rust: `EditorSettings` inside `UiSettings`; `DataSettings` and commands
  `data_settings_get` / `data_settings_update`, `data_location`,
  `data_reveal`, `data_reset`; `http_execute` honors the history limit.
- Frontend: schemas, commands, stores; `pages/editor-page.tsx`,
  `pages/data-page.tsx`; CodeMirror reads the editor settings.
- Docs: ADR-0016 (accepted on approval), `mvp.md`, `ipc-contracts.md`,
  `database-schema.md` (keys), fixtures.

Out of scope:
- Backup export / import of all data; proxy and certificates (own task).

## Specification

### Editor page

- **Font size** — select 11 / 12 / 13 / 14 / 16 px (default 12): every
  code editor (request body, response body).
- **Tab width** — select 2 / 4 spaces (default 2): `tabSize` and the
  indent unit of the request body editor.
- **Wrap long lines** — switch (default off): response body and request
  body editors (`EditorView.lineWrapping`).
- **Pretty-print JSON responses** — switch (default on): off opens JSON
  responses in Raw view (the switch in the response still works).
- **Auto-close brackets and quotes** — switch (default on): the JSON body
  editor's `autoClosePairs`.
- Changes apply at once to open editors (compartments, no rebuild).

### Data page

- **History** — select "Keep last 100 / 500 / 1000" / "Don't record"
  (default 500). Lowering it deletes the oldest entries (the select's
  description says so); "Don't record" stops new entries; existing ones
  stay until cleared.
- **Data folder** — the path (monospace, truncated, full path in a
  `Hint`) and a "Show in Finder" button ("Show in Explorer" on Windows,
  "Show in file manager" on Linux).
- **Clear history** — button, confirmation "Clear history?" →
  `history_clear`.
- **Reset all data** — destructive button, confirmation "Reset all data?"
  ("Every collection, environment, history entry, and open tab is deleted.
  Settings are kept. This cannot be undone.") with a typed confirmation
  ("reset") → `data_reset`, then the collections, environments, history,
  and tabs stores reload (tabs empty).

### Rust

- `models/settings.rs`: `EditorSettings` (validated values), `UiSettings {
  theme, editor }`; `DataSettings { history_limit }` (0 | 100 | 500 |
  1000, else `validation`, `field = "historyLimit"`).
- `db/settings.rs`: keys `ui.editor.fontSize`, `ui.editor.tabSize`,
  `ui.editor.wordWrap`, `ui.editor.autoPretty`,
  `ui.editor.autoCloseBrackets`, `history.limit`; missing / invalid →
  default.
- `db/history.rs`: insert prunes to the stored limit; limit 0 → no insert
  (`historyEntryId: null`); `prune(limit)` used by `data_settings_update`.
- `commands/data.rs`: `data_settings_get`, `data_settings_update`,
  `data_location`, `data_reveal`, `data_reset` (one transaction: delete
  requests' tabs session, history, environments, groups, collections).

## Files expected to change

- `src-tauri/src/models/settings.rs`, `db/settings.rs`, `db/history.rs`,
  `http/mod.rs` (limit), `commands/settings.rs`, `commands/data.rs`
  (create), `db/data.rs` (create, reset), `lib.rs`, `state.rs` (data dir
  kept for `data_location`), `tests/ipc_fixtures.rs` (+ tests)
- `fixtures/ipc/ui_settings.json`, `data_settings.json` (create)
- `src/lib/ipc/schemas/settings.ts`, `src/lib/ipc/commands/settings.ts`,
  `data.ts` (create) (+ tests)
- `src/features/settings/`: `ui-store.ts`, `data-store.ts` (create),
  `pages/editor-page.tsx`, `pages/data-page.tsx` (create), `settings-view.tsx`,
  `settings-nav.tsx`, `app/navigation.ts` (pages) (+ tests)
- `src/components/editor/code-editor.tsx` (editor settings),
  `src/features/response-viewer/response-viewer.tsx` (auto pretty)
  (+ tests)
- Docs listed in Scope; status of `0023` set to Done

## Constraints

- No new dependencies; no capability change (`data_reveal` runs in Rust).
- One row per setting, our own select / switch, quick `Hint` tooltips.
- Reset never deletes settings and always asks twice.

## Acceptance criteria

- [x] Tests cover: settings models (defaults, invalid values), storage keys,
      history limit (prune on lower, 0 records nothing), reset (everything
      but settings gone), new commands' fixtures; editor settings applied
      to open editors; Editor page rows; Data page (limit change, folder
      path and reveal, clear and reset confirmations, stores reloaded).
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [x] Manual check (user): change font size / tab width / wrap and see
      the editors follow; turn Pretty off; set history to 100 and to
      "Don't record"; open the data folder; reset all data.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Implementation notes

- `state.rs` did not change: `data_location` / `data_reveal` resolve the
  app data directory through `AppHandle::path()`; `data_reveal` shows
  `banqeer.db` selected in its folder.
- `http_execute` reads `history.limit` for each execution
  (`record_history`); `db::history::insert_with_limit` prunes to it,
  `prune` is used when the limit is lowered.
- `CodeEditor` takes `settings` (font size, tab width, wrap, auto-close) in
  one compartment plus the language compartment; callers pass
  `useEditorSettings()` (request body, response body). The response
  viewer's initial Pretty / Raw view follows `autoPretty`.
- Reset: Rust deletes the data; the webview empties its tabs and reloads
  collections, environments, and history. Clear history uses the existing
  `history_clear`.
- `platform()` (`lib/utils/shortcut.ts`) names the reveal button: Finder,
  Explorer, or file manager.

