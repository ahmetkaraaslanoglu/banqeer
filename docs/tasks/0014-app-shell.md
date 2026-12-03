# 0014. App shell, tab bar, and URL bar

- Status: In review
- Assigned agent: senior-implementer (React components, stores, startup)
- Related ADRs: 0003, 0004, 0005, 0011
- Related docs: `docs/product/mvp.md` (Requests, Responses, Organization),
  `docs/architecture/system-overview.md` (section 1, key flow "Startup"),
  `docs/architecture/folder-structure.md`, `docs/tasks/0009-tabs-session.md`,
  `docs/tasks/0010-tab-execution.md`

## Goal

The first usable screen: the app loads its data at startup, shows open
tabs, and lets the user pick a method, type a URL, send (or cancel) the
request, and see the result. Every later UI task (editors, response viewer,
sidebar, environments, settings, import/export) plugs into this layout.

## Scope

In scope:
- `src/app/startup.ts`: loads settings, collections, environments, and the
  tab session in parallel.
- `src/app/app-shell.tsx`: loading screen, error screen with Retry, layout
  (sidebar placeholder + main area).
- `src/features/tabs/tab-bar.tsx`: tabs, new tab, close (with an unsaved
  changes confirmation), dirty dot, empty state.
- `src/features/request-editor/url-bar.tsx`: method picker, URL field,
  Send / Cancel.
- `src/features/response-viewer/response-summary.tsx`: status, time, size,
  error / cancelled / sending states, and a plain text preview.
- Hand-written shadcn-style primitives in `src/components/ui/`: `input.tsx`,
  `alert-dialog.tsx` (on the installed `radix-ui` package).
- Small pure helpers: `formatBytes`, `formatDuration` in
  `src/lib/utils/format.ts`.

Out of scope (later UI tasks):
- Params, headers, body, auth editors (next: request editor task).
- The real response viewer (CodeMirror JSON view, headers tab, save / show
  in folder buttons).
- Collections sidebar tree, save / save as UI, history list.
- Environment picker and manager, settings screen, TLS warning banner.
- cURL paste / copy and collection import / export menus.
- Flushing the tab session on window close (needs a window capability; the
  500 ms debounce already persists changes).
- Tab drag reordering, keyboard shortcuts other than Send.

## Specification

### Startup (`src/app/startup.ts`)

- `startApp(): Promise<void>` runs `load()` of the settings, collections,
  environments, and tabs stores in parallel and resolves when all have
  finished (each store records its own `status` and `error`).
- `useStartup()` hook: `{ status: "loading" | "ready" | "error", error, retry }`.
  `ready` when all four stores are `ready`; `error` when any is `error`
  (the first error's message is shown). `retry()` loads only the stores
  that failed.
- Called once from `AppShell` (guarded against React StrictMode's double
  effect, so `load()` is not run twice).

### App shell (`src/app/app-shell.tsx`)

- Loading: a centered "Loading…" text.
- Error: the error message (`role="alert"`) and a "Retry" button.
- Ready: a left sidebar (`aria-label="Sidebar"`, "Collections" heading and
  a "Coming soon" placeholder, app name and version from `app_info` at the
  bottom; a failed `app_info` just hides the version) and the main area:
  tab bar, then the active tab's URL bar and response summary.
- No tabs open: an empty state ("No open requests" and a "New request"
  button calling `newTab()`).
- The `CodeEditor` placeholder from task 0001 is removed from the shell
  (the component stays for the response viewer).

### Tab bar (`src/features/tabs/tab-bar.tsx`)

- `role="tablist"`; each tab is a `role="tab"` button with
  `aria-selected`, showing the method (colored, short) and the title
  (truncated, full title as `title` attribute). Clicking activates it.
- A dirty tab (`isTabDirty`) shows a dot with `aria-label="Unsaved changes"`.
- Each tab has a close button (`aria-label="Close <title>"`). A clean tab
  closes at once; a dirty tab opens an alert dialog "Close without
  saving?" with "Cancel" and "Close tab". (Saving from this dialog comes
  with the save UI.)
- A "+" button (`aria-label="New tab"`) calls `newTab()`.
- Middle-click on a tab closes it the same way. The bar scrolls
  horizontally when tabs do not fit.

### URL bar (`src/features/request-editor/url-bar.tsx`)

- Method: a native `<select>` (`aria-label="Method"`) with the seven
  methods, colored by method. Changing it calls `updateDraft`.
- URL: an input (`aria-label="URL"`, placeholder
  "Enter URL or paste text", `spellCheck` off) bound to `draft.url` via
  `updateDraft`. Params are not re-synced from the URL in this task (the
  params editor task does that).
- Send: a button "Send" calling `send(tabId)`; while the tab is sending it
  becomes "Cancel" calling `cancel(tabId)`. Cmd/Ctrl+Enter in the URL field
  sends.

### Response summary (`src/features/response-viewer/response-summary.tsx`)

For the active tab's execution (`selectTabExecution`):
- `idle` without a response: "Send a request to see the response here."
- `sending`: "Sending…" (with the previous response kept below, dimmed).
- `done`: status code and status text (green 2xx, blue 3xx, amber 4xx,
  red 5xx), time (`formatDuration`), size (`formatBytes`); when
  `unresolvedVariables` is not empty, "Unresolved variables: a, b"; when
  `tlsVerificationDisabled`, "TLS verification is off"; then the body: a
  text body in a read-only `<pre>` (with "Preview truncated" when
  `truncated`), a binary body as "Binary body (size), not shown".
- `error`: the error message (`role="alert"`).
- `cancelled`: "Request cancelled" above the kept response.

### Helpers (`src/lib/utils/format.ts`)

- `formatBytes(n)`: `0 B`, `512 B`, `1.5 KB`, `2.0 MB` (1024 based, one
  decimal from KB).
- `formatDuration(ms)`: `850 ms`, `1.25 s` (from 1000 ms), `2 min 5 s`
  (from 60 s).

## Files expected to change

- `src/app/app-shell.tsx`, `src/app/app-shell.test.tsx`,
  `src/app/startup.ts` (+ test)
- `src/features/tabs/tab-bar.tsx` (+ test)
- `src/features/request-editor/url-bar.tsx` (+ test),
  `src/features/request-editor/.gitkeep` (delete if present)
- `src/features/response-viewer/response-summary.tsx` (+ test),
  `src/features/response-viewer/.gitkeep` (delete if present)
- `src/components/ui/input.tsx`, `src/components/ui/alert-dialog.tsx`
  (create)
- `src/lib/utils/format.ts` (+ test)
- `docs/architecture/folder-structure.md`, `docs/tasks/0014-app-shell.md`;
  status of `0013` set to Done

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies (radix-ui, lucide-react, Tailwind, shadcn styles are
  installed); no Rust changes; no capability changes.
- Components call store actions only; no IPC from components except the
  existing `getAppInfo` wrapper.
- Never log drafts, URLs, or responses.
- Accessible names on every control (tests query by role and name).

## Acceptance criteria

- [x] Tests cover:
  - startup: all four stores loaded, `ready`; one failing → `error` with
    its message, `retry` reloads only the failed store; StrictMode does not
    load twice;
  - shell: loading, error + Retry, empty state + New request, version
    shown;
  - tab bar: renders tabs with method and title, activates on click, dirty
    dot, close clean tab, close dirty tab asks (Cancel keeps, Close tab
    closes), new tab;
  - URL bar: method change and URL typing update the draft, Send calls
    `send`, Cancel while sending, Cmd/Ctrl+Enter sends;
  - response summary: each state, status colors by class, text, truncated,
    binary, unresolved variables, TLS off;
  - `formatBytes`, `formatDuration`.
- [x] `pnpm typecheck && pnpm lint && pnpm test` pass; Rust checks still
      pass (no Rust changes).
- [ ] Manual check (user): `pnpm tauri dev` opens the app; open tabs, type
      a URL such as `https://httpbin.org/get`, send, see the status and
      body; cancel a slow request (`https://httpbin.org/delay/5`); restart
      and see the tabs restored.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- Layout only gains real content here; the sidebar is a placeholder.
- The response summary's `<pre>` preview is temporary until the response
  viewer task.

## Implementation notes

- The "+" button is labelled "New tab" (not "New request") so it does not
  clash with the empty state's "New request" button.
- Method colors and short labels live in
  `features/request-editor/method-style.ts`, status colors in
  `features/response-viewer/status-style.ts` (React Fast Refresh needs
  component files to export only components).
- `startApp()` keeps its promise, so a second call (StrictMode) does not
  load again; `resetStartup()` exists for tests.
- Startup uses each store's `status`; an `error` set later by a mutation
  (status still `ready`) does not bring back the startup error screen.
- `src/index.css` (outside the file list): `--font-mono` without
  `ui-monospace`, because macOS WebKit resolved it to a private font name
  and fell back to Times New Roman (seen in the `tauri dev` log).
- Revision after the user's first look: the native method `<select>` was
  replaced by our own menu (`features/request-editor/method-picker.tsx`,
  radix `DropdownMenu`, `aria-label="Method"`, radio items); method and URL
  form one 32 px bar with smaller text, the Send / Cancel button sits next
  to it; the tab bar is 32 px high with smaller text. `components/ui/input.tsx`
  is no longer used by the URL bar (kept for the editors).
- Second revision (user request): an activity bar on the far left (first placed on the right, moved left at the user's request)
  (`app/activity-bar.tsx`, icons with tooltips: Collections, Environments,
  History, Settings at the bottom) switches the sidebar's section
  (`app/navigation.ts`, a small Zustand store); a "Hide / Show sidebar"
  button at the top of the bar toggles the sidebar (choosing a section
  always shows it). Each section is a placeholder until its
  own task.
- Fonts (user request, user approved adding the dependency): DM Sans
  (UI) and JetBrains Mono (URL, bodies) bundled with
  `@fontsource-variable/dm-sans` and `@fontsource-variable/jetbrains-mono`,
  imported in `src/main.tsx`, set as `--font-sans` / `--font-mono` in
  `src/index.css`; recorded in `dependencies.md`.
- The manual check above is open until the user tries the app.

