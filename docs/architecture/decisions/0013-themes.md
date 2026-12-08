# 0013. Light and dark themes

- Status: Accepted (`UiSettings` extended with `editor` by 0016; the activity
  bar theme button removed by user decision on 2026-12-08, task 0028: the theme
  is chosen only in Settings → Appearance)
- Date: 2026-12-03

## Context

The user asked for a light and a dark theme (2026-12-03). They are not in
the approved MVP scope, so this ADR adds them with the user's approval.
`src/index.css` already defines the shadcn/ui light (`:root`) and dark
(`.dark`) color variables, and every component uses those variables, so no
component needs a rewrite. Open points: where the choice is stored, how it
reaches the native window (title bar), and how a flash of the wrong theme at
startup is avoided.

## Decision

- **Choices:** `light`, `dark`, and `system` (follow the operating system).
  Default: `system`. There are two themes; `system` only picks one of them.
- **Storage:** `app_settings` key `ui.theme` (ADR-0009: SQLite is the only
  store). A missing or invalid value falls back to `system`.
- **IPC:** `ui_settings_get() -> UiSettings` and
  `ui_settings_update(settings: UiSettings) -> UiSettings`, with
  `UiSettings { theme: "light" | "dark" | "system" }`. Separate from
  `HttpSettings`, so changing the theme never rebuilds the HTTP client.
- **Native window from Rust:** at startup (before the webview loads) and on
  every `ui_settings_update`, Rust sets the main window theme
  (`set_theme(Some(Light | Dark))`, `None` for `system`). The title bar then
  matches, and the webview's `prefers-color-scheme` follows the window. No
  window permission is granted to the webview (the webview never calls
  `setTheme`), so the capability file does not change.
- **Webview:** `<html>` gets the `dark` class when the effective theme is
  dark: explicit `dark`, or `system` with `prefers-color-scheme: dark`
  (tracked live). A tiny module imported first in `main.tsx` applies the
  class from `prefers-color-scheme` before the first render; because Rust has
  already set the window theme, that is already the stored choice (no flash).
  No inline script (CSP `script-src 'self'`).
- **UI:** a quick sun/moon button in the activity bar (above Settings)
  switches between light and dark; the Settings section offers Light / Dark /
  System.

## Alternatives considered

- **`localStorage` for the theme:** synchronous at startup, but a second
  store next to SQLite, against ADR-0009.
- **Webview calls `getCurrentWindow().setTheme()`:** needs the
  `core:window:allow-set-theme` permission; setting it from Rust keeps the
  capability list minimal and lets Rust apply it before the first paint.
- **Only light and dark, no `system`:** simpler, but users expect a desktop
  app to follow the OS appearance.
- **Custom or more themes:** out of scope; the CSS variables leave room for
  them later.

## Consequences

- `mvp.md` gains an "Appearance" item under Settings.
- New IPC commands and a fixture; one new `app_settings` key.
- On Linux the webview's `prefers-color-scheme` may not follow the window
  theme on every desktop; the explicit `dark` class still applies the
  stored choice once settings are loaded (only the startup frame may differ).
