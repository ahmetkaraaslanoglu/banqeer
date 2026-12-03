# 0015. Light and dark themes

- Status: In review
- Assigned agent: senior-implementer (settings in Rust, window theme, IPC,
  React)
- Related ADRs: 0005, 0009, 0013
- Related docs: `docs/architecture/decisions/0013-themes.md`,
  `docs/product/mvp.md` (Settings), `docs/architecture/database-schema.md#app_settings`,
  `docs/architecture/ipc-contracts.md`, `docs/tasks/0014-app-shell.md`

## Goal

Let the user choose Light, Dark, or System (default) appearance. The choice
is stored locally, applied to the native window and the webview at startup
without a flash, and switchable from a quick button and the Settings
section (ADR-0013).

## Scope

In scope:
- ADR-0013 (Proposed → Accepted on the user's approval), `mvp.md`
  Appearance item.
- Rust: `UiSettings`, `Theme`; `db::settings::get_ui` / `update_ui`;
  `ui_settings_get`, `ui_settings_update`; window theme at startup and on
  update.
- Frontend: schema and command wrappers, `features/settings/ui-store.ts`
  (or the existing settings store extended), `app/theme.ts` (class on
  `<html>`, system tracking, early apply), activity bar theme button,
  Appearance control in the Settings section.
- IPC fixture `ui_settings.json`.

Out of scope:
- The rest of the Settings screen (HTTP settings form, TLS banner): its own
  task.
- Custom colors, more themes, per-tab themes.
- Changing the code editor (CodeMirror) theme: no editor is shown yet; the
  response viewer task uses the theme.

## Specification

### Rust

- `models/settings.rs`: `Theme` enum (`light`, `dark`, `system`, serde
  lowercase), `UiSettings { theme: Theme }` (camelCase,
  `deny_unknown_fields`, `Default` = `system`), `KEY_THEME = "ui.theme"`.
- `db/settings.rs`: `get_ui(pool)` (missing or unreadable → default, a
  warning without the value logged), `update_ui(pool, &UiSettings)`
  (upsert).
- `commands/settings.rs`: `ui_settings_get() -> UiSettings` (reads the
  database), `ui_settings_update(settings: UiSettings) -> UiSettings`:
  persist, then set the main window theme; returns the stored value. A
  failure to set the window theme is logged and does not fail the command
  (the setting is stored).
- `lib.rs` setup: after `AppState::initialize`, read `get_ui` and set the
  main window theme before the webview loads its page (failures logged,
  startup continues with the OS theme).
- Helper `fn window_theme(theme: Theme) -> Option<tauri::Theme>`
  (`system` → `None`), unit-tested.

### IPC

- `ui_settings_get`: none → `UiSettings`.
- `ui_settings_update`: `{ settings: UiSettings }` → `UiSettings`.
- Fixture `fixtures/ipc/ui_settings.json`: the three theme values.

### Frontend

- `lib/ipc/schemas/settings.ts`: `ThemeSchema`, `UiSettingsSchema`;
  `lib/ipc/commands/settings.ts`: `getUiSettings()`, `updateUiSettings(s)`.
- `features/settings/ui-store.ts` (Zustand): `uiSettings`, `status`,
  `error`, `load()`, `setTheme(theme)` (optimistic: the class changes at
  once; on failure the previous theme is restored and `error` set). Loaded
  at startup with the other stores (`app/startup.ts`).
- `app/theme.ts`:
  - `resolveTheme(theme, prefersDark): "light" | "dark"` (pure).
  - `applyTheme(effective)`: toggles `dark` on `document.documentElement`
    and sets `color-scheme` (native scrollbars and form controls follow).
  - `applyInitialTheme()`: from `matchMedia("(prefers-color-scheme: dark)")`,
    imported first in `main.tsx` (before CSS and React).
  - `useThemeSync()`: in `AppShell`, applies the stored theme and, for
    `system`, follows `prefers-color-scheme` changes.
- Activity bar: a button above Settings, sun icon in dark mode / moon in
  light mode, `aria-label` "Switch to light theme" / "Switch to dark theme",
  tooltip the same; it sets the explicit opposite theme.
- Settings section of the sidebar: an "Appearance" group with a
  three-option segmented control (`role="radiogroup"`, `aria-label`
  "Theme": Light, Dark, System).
- Colors: every custom color class from task 0014 already has a `dark:`
  variant; check the dark theme visually and fix what looks wrong
  (contrast of method and status colors, borders).

## Files expected to change

- `docs/architecture/decisions/0013-themes.md` (create), decisions
  `README.md`, `docs/product/mvp.md`, `docs/architecture/database-schema.md`,
  `docs/architecture/ipc-contracts.md`, `docs/architecture/folder-structure.md`,
  `docs/tasks/0015-theme.md`; status of `0014` set to Done
- `src-tauri/src/models/settings.rs`, `src-tauri/src/db/settings.rs`,
  `src-tauri/src/commands/settings.rs`, `src-tauri/src/lib.rs`
- `src-tauri/tests/ipc_fixtures.rs`, `fixtures/ipc/ui_settings.json`
  (create, generated)
- `src/lib/ipc/schemas/settings.ts`, `src/lib/ipc/commands/settings.ts`
  (+ tests), `src/lib/ipc/contract.test.ts`
- `src/features/settings/ui-store.ts` (+ test)
- `src/app/theme.ts` (+ test), `src/main.tsx`, `src/app/startup.ts`
  (+ test), `src/app/app-shell.tsx` (+ test), `src/app/activity-bar.tsx`
  (+ test), `src/features/settings/appearance.tsx` (+ test), small color
  fixes in task 0014 components if the dark theme needs them

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies, no migration, no capability change (Rust sets the
  window theme).
- Must not change: existing IPC shapes and fixtures, `HttpSettings`.

## Acceptance criteria

- [x] Tests cover:
  - Rust: `Theme` / `UiSettings` serde (strict, lowercase), default
    `system`; `get_ui` default, stored value, unreadable value → default;
    `update_ui` round trip; `window_theme` mapping;
  - Vitest: schemas and wrappers; ui store load, optimistic `setTheme`,
    rollback on failure; `resolveTheme`; `applyTheme` class and
    `color-scheme`; `useThemeSync` follows system changes only in
    `system`; startup loads the ui store; activity bar button label and
    action; Appearance control; fixture parses.
- [x] `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
      `cargo test` pass; `pnpm typecheck && pnpm lint && pnpm test` pass.
- [ ] Manual check (user, `pnpm tauri dev`): switch themes from the button
      and from Settings, title bar follows, restart keeps the choice with
      no flash, System follows a macOS appearance change.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- The webview never sets the window theme; Rust does.
- `system` is the default and follows OS changes live.

## Implementation notes

- `src/app/initial-theme.ts` (a side-effect module imported first in
  `main.tsx`) calls `applyInitialTheme()`; not in the file list above.
- The ui store is a separate store (`features/settings/ui-store.ts`), loaded
  first at startup; `setTheme` is optimistic and only the latest call may
  confirm or roll back.
- The theme button sits above Settings at the bottom of the activity bar;
  the Settings section shows only Appearance for now.
- Rust sets the window theme in `setup` after reading `ui.theme`; Tauri
  may have started loading the page by then, so `useThemeSync` re-applies
  the stored choice once settings load (system changes are tracked live).

