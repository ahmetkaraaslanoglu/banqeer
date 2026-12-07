# 0023. Settings pages and TLS warning banner

- Status: In review
- Assigned agent: implementer (React form, one store)
- Related ADRs: 0006, 0009, 0013
- Related docs: `docs/product/mvp.md` (Settings),
  `docs/architecture/ipc-contracts.md#settings`, `docs/tasks/0003-http-settings.md`

## Goal

Let the user change the global HTTP settings (timeout, redirects, TLS
verification) in the Settings section, and show the prominent, persistent
warning the MVP requires while TLS verification is off. The backend and the
settings store exist since task 0003.

## Scope

Revised after the user's review (2026-12-07): settings do not fit the
sidebar. The sidebar lists the settings pages; the selected page fills the
main area (where the request tabs are), with the tab bar kept on top.

In scope:
- Navigation: `mainView` follows the section in `app/navigation.ts`:
  while Settings is selected the main area shows the settings page and
  the tab bar (tabs, "+", environment picker) is hidden, so no request can
  be opened there; choosing Settings always starts at General
  (`openSettings(page = "general")`); Collections, Environments, and
  History show the request tabs.
- `features/settings/settings-nav.tsx` (sidebar list with icons,
  `aria-current="page"`), `settings-view.tsx` (main area),
  `settings-layout.tsx` (`SettingsPage`, `SettingsCard`, `SettingRow`), and
  pages in `features/settings/pages/`: General (the HTTP card), Appearance
  (the theme card), Shortcuts (from `shortcut-list.ts`, platform keys),
  About (version, MIT license, built with, privacy note).
- `features/settings/http-settings.tsx`: the "HTTP" group of the Settings
  section, above "Appearance".
- `components/ui/switch.tsx`: our own on/off switch (`role="switch"`).
- `features/settings/tls-banner.tsx`: the warning under the tab bar.

Out of scope:
- Any Rust or IPC change; per-request settings (ADR-0006 rejected them);
  proxy, certificates, or other settings not in `mvp.md`.

## Specification

### HTTP group (`http-settings.tsx`)

- Heading "HTTP". Rows (label left, control right, a one-line description
  under the label):
  - **Request timeout** — "Stop waiting after this long. 0 = no limit.":
    a number field in seconds (`aria-label="Request timeout in seconds"`,
    0–86400, whole seconds) and quick choices 10 s / 30 s / 60 s / No limit
    (our own segmented buttons). The field commits on blur or Enter;
    invalid input shows "Enter a whole number of seconds (0–86400)." and is
    not saved. Stored as `timeoutMs = seconds × 1000`.
  - **Follow redirects** — "Follow up to 10 redirects automatically.":
    switch.
  - **Verify TLS certificates** — "Reject servers with invalid or
    self-signed certificates.": switch. Turning it off asks first (alert
    dialog "Turn off certificate verification?" — "Requests will accept
    any certificate, including forged ones. Only do this for local or test
    servers." — Cancel / "Turn off"); turning it on applies at once.
- Every change calls `update({ ...settings, … })`; the store keeps the
  previous value on failure and the error shows under the group
  (`role="alert"`). Controls are disabled while the settings are not loaded.

### Switch (`components/ui/switch.tsx`)

- `<button role="switch" aria-checked>` with a sliding thumb, 32×18 px,
  keyboard: Space / Enter; `disabled` supported. Accessible name from
  `aria-label` or a `<label>`.

### TLS banner (`tls-banner.tsx`)

- Shown under the tab bar in every view (also with no tab open) while
  `selectTlsVerificationDisabled` is true; `role="alert"`, amber/red,
  shield-off icon: "TLS certificate verification is off. Responses may come
  from a server that is not who it claims to be." and a "Turn on" button
  that sets `verifyTls: true` (no confirmation) and a "Settings" link
  button that opens the Settings section. Not dismissible.

### Settings section

- Superseded by the revised scope above: `app-shell.tsx` shows
  `SettingsNav` in the sidebar and `SettingsView` in the main area.

## Files expected to change

- `src/components/ui/switch.tsx` (create, + test)
- `src/features/settings/http-settings.tsx`, `tls-banner.tsx`, `timeout.ts`
  (create, with tests)
- `src/app/app-shell.tsx`, `navigation.ts` (+ tests)
- `src/features/settings/settings-nav.tsx`, `settings-view.tsx`,
  `settings-layout.tsx`, `shortcut-list.ts` (+ test), `pages/*.tsx`;
  `appearance.tsx` (card layout)
- `src/features/tabs/tab-bar.tsx`
- `src/components/ui/select-menu.tsx`, `kbd.tsx` (create, with tests),
  `src/app/empty-tab.tsx`,
  `src/components/ui/alert-dialog.tsx` (`variant` on the action) and the
  dialogs that use it
- `docs/product/mvp.md` (settings pages, approved 2026-12-07)
- `src-tauri/src/menu.rs` (create), `src-tauri/src/lib.rs`,
  `src/features/tabs/close-tab-shortcut.ts` (create), `tab-bar.tsx`
  (+ tests), `docs/architecture/ipc-contracts.md` (events)
- `docs/architecture/folder-structure.md`, this file; status of `0022` set
  to Done

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies or capability changes. One Rust change at the user's
  request: the macOS menu for Cmd+W (see the notes).
- Our own controls (no native checkbox / select).
- Accessible names on every control; tooltips through `Hint`.

## Acceptance criteria

- [x] Tests cover: switch (toggle, keyboard, disabled); timeout field
      (commit on blur / Enter, quick choices, invalid input kept local,
      milliseconds sent); redirects switch; TLS off asks first (Cancel keeps
      it on), on applies at once; store error shown; banner shown only while
      TLS is off, "Turn on" and "Settings" actions; Settings section order.
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [x] Manual check (user): change the timeout and see a slow request
      (`https://httpbin.org/delay/5` with 2 s) time out; turn redirects off
      and see a 302 from `https://httpbin.org/redirect/1`; turn TLS off,
      see the banner, open `https://self-signed.badssl.com/`, turn it back
      on from the banner.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- The banner must not be dismissible while TLS is off (MVP).
- The store already ignores out-of-order update results.

## Implementation notes

- `parseTimeoutSeconds` / `MAX_TIMEOUT_SECONDS` live in `timeout.ts` (a
  component file may only export components, for React Fast Refresh).
- The timeout field is keyed by the stored value, so a change from the
  store (e.g. a preset) resets the typed text; invalid text stays local
  until it is fixed.
- The banner sits between the tab bar and the tabs error bar in
  `app-shell.tsx`, so it shows in every view, also with no tab open.
- Follow-up tasks agreed with the user: 0024 Editor page (font size, tab
  size, word wrap, auto pretty, auto-close) and Data page (history limit,
  data folder, clear history, reset all data); later, with an ADR: proxy,
  custom CA and client certificates, default headers, maximum redirects.
- Revisions after the user's check (2026-12-07):
  - Shortcuts show each key of a combination in its own `kbd` box
    (`ShortcutEntry.keys` is a list).
  - `AlertDialogAction` takes a `variant` that goes into `buttonVariants`;
    with a class added afterwards the outline "Don't save" button kept the
    primary button's dark text. Every dialog now passes `variant`.
  - Theme is one row with our own select with icons
    (`components/ui/select-menu.tsx`), not three buttons: settings should
    stay calm and one line each where possible.
  - Request timeout is one combo field on the row: type whole seconds, or
    pick a preset from its menu (No limit, 5 s, 10 s, 30 s, 1 min, 2 min,
    5 min); the field is 112 px wide and shows "∞" for 0.
  - Keys per platform (`isMac()` from `navigator.platform`): macOS shows
    symbols (⌘ ⌥ ⌃ ⇧ ↵); Windows and Linux show names (Ctrl, Alt, Shift,
    Enter). Also used by the empty state and the Send tooltip
    (`enterKey()`).
- Added at the user's request (2026-12-07): Cmd+W closes the active
  request tab instead of the app window. macOS: our own native menu
  (`src-tauri/src/menu.rs`: app, File with "Close Tab" Cmd+W and "Close
  Window" Cmd+Shift+W, Edit, View, Window), which emits `menu://close-tab`;
  Windows / Linux: Ctrl+W from the keyboard. `useCloseTabShortcut` in the
  tab bar closes the active tab (asking first when it is dirty); on
  settings pages the tab bar is hidden, so it does nothing there. Listed on
  the Shortcuts page.
- After the user's check: the empty state and the settings pages are not
  selectable (`select-none`): a drag selected their text, and the
  full-width heading drew a selection band that looked like a layout bug.
  Key combinations everywhere use `components/ui/kbd.tsx` (`KeyCombo`, one
  box per key), also in the empty state; `modKey()` gives ⌘ / Ctrl.
- After the user's check: in Settings the request tabs and "+" are hidden
  (a request could be opened from there), and entering Settings always
  shows General.

