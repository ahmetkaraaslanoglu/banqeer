# Folder Structure

Status: **Accepted** (ADR-0004). The skeleton was created in task 0001
(bootstrap); feature folders are still empty. Deviations from the layout below,
including those caused by the official Tauri 2 scaffold, are listed in
"Bootstrap notes" at the end.

```
banqeer/
├── CLAUDE.md                     # Concise project rules for Claude Code
├── README.md
├── LICENSE                       # MIT (added when the repository is created)
├── .claude/
│   ├── settings.json             # Shared, safe permission defaults
│   ├── agents/                   # Project subagents
│   └── skills/                   # Project skills (placeholder for now)
├── docs/
│   ├── product/                  # Product scope
│   ├── architecture/             # Architecture docs + dependencies.md
│   │   └── decisions/            # ADRs (NNNN-title.md)
│   ├── agents/                   # AI workflow documentation
│   └── tasks/                    # Task specifications (NNNN-title.md)
│
├── fixtures/
│   └── ipc/                      # JSON written by Rust contract tests, read by Vitest
│
├── src/                          # Frontend (React + TypeScript)
│   ├── main.tsx
│   ├── app/                      # App shell, layout, startup loading, error screen
│   ├── features/                 # Feature modules (vertical slices)
│   │   ├── tabs/                 # Tab bar, tab store (drafts, dirty, send/cancel)
│   │   ├── request-editor/       # URL bar, params, headers, body, auth editors
│   │   ├── response-viewer/      # Status line, headers, body views, save / show in folder
│   │   ├── collections/          # Sidebar tree, collection store
│   │   ├── environments/         # Environment manager, environment store
│   │   ├── history/              # History list, history store
│   │   ├── settings/             # HTTP settings, TLS warning banner
│   │   └── import-export/        # cURL and collection import/export dialogs
│   ├── components/
│   │   ├── ui/                   # shadcn/ui generated components
│   │   └── editor/               # Shared CodeMirror wrapper and extensions
│   └── lib/
│       ├── ipc/                  # The only place that calls invoke()
│       │   ├── client.ts         # invoke wrapper: Zod-validate result and error
│       │   ├── errors.ts         # AppError schema and type
│       │   ├── schemas/          # Zod schemas of shared IPC types
│       │   └── commands/         # One typed function per Rust command, by domain
│       ├── variables/            # {{name}} tokenizer for highlighting only
│       └── utils/
│
└── src-tauri/                    # Native core (Rust)
    ├── Cargo.toml
    ├── tauri.conf.json           # CSP, bundle targets
    ├── capabilities/             # Tauri 2 permissions (default.json)
    ├── migrations/               # SQLx migrations (NNNN_description.sql)
    ├── tests/                    # Integration tests (HTTP engine with wiremock)
    └── src/
        ├── main.rs
        ├── lib.rs                # Tauri builder, plugins, setup, command registration
        ├── state.rs              # AppState { db, http }
        ├── error.rs              # AppError, serialized to IPC
        ├── models/               # Serde types shared by commands, db, codecs
        │   ├── request.rs        # RequestDraft, KeyValue, RequestBody, Auth
        │   ├── collection.rs     # Collection, Folder, SavedRequest, CollectionTree
        │   ├── environment.rs
        │   ├── history.rs
        │   ├── response.rs       # HttpResponse, ResponseBody
        │   └── settings.rs
        ├── commands/             # Thin IPC handlers, one module per domain
        │   ├── http.rs
        │   ├── response.rs       # save body, reveal saved file
        │   ├── collections.rs
        │   ├── environments.rs
        │   ├── history.rs
        │   ├── tabs.rs
        │   ├── settings.rs
        │   └── import_export.rs
        ├── http/
        │   ├── mod.rs            # execute(): the request lifecycle
        │   ├── build.rs          # draft → reqwest::Request (URL, query, headers, body)
        │   ├── auth.rs           # apply Basic / Bearer / API Key
        │   ├── client.rs         # build reqwest::Client from settings
        │   ├── executions.rs     # executionId → AbortHandle registry
        │   ├── response.rs       # read with limit, classify, preview
        │   └── body_store.rs     # temp body files, cleanup budget, saved file paths
        ├── variables.rs          # {{name}} resolution
        ├── codecs/
        │   ├── curl.rs           # import (parse) and export
        │   └── collection.rs     # banqeer collection JSON v1
        └── db/
            ├── mod.rs            # open, pragmas, migrate
            ├── collections.rs    # collections, folders, requests
            ├── collection_files.rs # collection export read / import insert
            ├── environments.rs
            ├── history.rs
            ├── tabs.rs
            └── settings.rs
```

## Conventions

- **Feature-first frontend.** Each feature owns its components, hooks, and
  store (`store.ts`). Shared UI goes in `components/`, shared logic in `lib/`.
  A feature may import another feature's store, but not its internal
  components; shared pieces move to `components/` when a second feature needs
  them.
- **IPC only through `lib/ipc`.** Components and stores import the typed
  command functions; nothing else imports `@tauri-apps/api/core`.
- **Thin commands.** Rust command handlers deserialize input, call a domain
  function, and map errors. Domain functions take explicit arguments
  (`&SqlitePool`, `&reqwest::Client`) so they can be unit-tested without Tauri.
- **No trait abstractions by default.** Introduce a trait only when there are
  two real implementations (for example in tests where a plain value is not
  enough).
- **Tests next to code.** Frontend: `*.test.ts(x)` beside the module. Rust:
  `#[cfg(test)]` modules, plus `src-tauri/tests/` for integration tests.
- **File names:** kebab-case for TS files and folders; snake_case for Rust.
- **Migrations:** until the first release, one migration (`0001`) edited in
  place, local databases reset with `pnpm db:fresh` (ADR-0015); after it,
  append-only: never edit an applied migration, add a new one.

## Bootstrap notes (task 0001)

Created by `create-tauri-app` 4.7.5 (template `react-ts`, pnpm) in a temporary
folder and merged without overwriting existing files. Differences from the
tree above:

- Root files from the template and tooling: `package.json`,
  `pnpm-lock.yaml`, `index.html`, `vite.config.ts` (also holds the Vitest
  config), `tsconfig.json`, `tsconfig.node.json`, `components.json`,
  `eslint.config.js`, `.prettierrc.json`, `.prettierignore`, `.gitignore`.
- `src/index.css`: Tailwind v4 entry and shadcn/ui theme variables.
  `src/vite-env.d.ts` is kept from the template.
- `src/lib/utils/` is a folder with `index.ts` (the `cn` helper);
  `components.json` points the shadcn `utils` alias to `@/lib/utils`.
- `src/lib/ipc/zod-config.ts`: turns on Zod's `jitless` mode (CSP, Q16).
- `src/app/app-shell.tsx`: the empty shell (sidebar placeholder, main area,
  `app_info` line, an empty CodeMirror editor kept for CSP checks).
- Empty folders (`src/features/*`, `src/lib/variables`) contain a `.gitkeep`
  so they survive in git. `src-tauri/migrations` had one too until task 0002
  added `0001_initial_schema.sql`; `sqlx::migrate!()` accepted the empty
  folder (no no-op migration was needed) and ignores `.gitkeep`.
- `src-tauri/src/http/` has only `mod.rs` and `body_store.rs` (startup
  cleanup of `responses/`); `codecs/mod.rs` and `variables.rs` are empty
  module stubs; `models/app.rs` and `commands/app.rs` hold `app_info`.
  Task 0003 added `http/client.rs` and the settings modules
  (`models`, `db`, `commands`, `features/settings/store.ts`).
  Task 0004 replaced the `variables.rs` stub with the resolver, added
  `models/request.rs`, and added `src/lib/variables/tokenize.ts` (its
  `.gitkeep` was removed).
  Task 0005 added the environment modules (`models`, `db`, `commands`,
  `features/environments/store.ts`) and `db::NOW_SQL` / `now_sql!` for
  timestamps.
  Task 0006 added the rest of `http/` as planned, plus
  `http/execute_tests.rs` (end-to-end tests of `execute` against `wiremock`),
  `models/http.rs`, and `commands/http.rs`.
  Task 0007 added the history modules (`models`, `db`, `commands`,
  `features/history/store.ts`).
  Task 0008 added the collection modules (`models/collection.rs`,
  `db/collections.rs` with its tests in `db/collections_tests.rs`,
  `commands/collections.rs`, `features/collections/store.ts`).
  Task 0009 added the tab session modules (`models/tab.rs`, `db/tabs.rs`,
  `commands/tabs.rs`, `features/tabs/store.ts`).
  Task 0010 added sending to the tab store (`features/tabs/execution.test.ts`).
  Task 0011 added `models/response.rs` (`SavedBody`; `HttpResponse` stays in
  `models/http.rs` from task 0006), `commands/response.rs`, the save and
  reveal parts of `http/body_store.rs`, and the tab store's response file
  actions (`features/tabs/response-files.test.ts`).
  Task 0012 added `models/curl.rs`, `codecs/curl.rs` (tests in
  `codecs/curl_tests.rs`), `commands/import_export.rs` (cURL commands; the
  collection commands follow in the next task), and the tab store's cURL
  actions (`features/tabs/curl.test.ts`).
  Task 0013 added `codecs/collection.rs` (tests in
  `codecs/collection_tests.rs`), `db/collection_files.rs` (tests in
  `db/collection_files_tests.rs`), the collection commands in
  `commands/import_export.rs`, the collections store's file actions
  (`features/collections/files.test.ts`), and the example file
  `fixtures/collections/example.banqeer.json`.
  Task 0014 added the first UI: `app/startup.ts` (startup loading),
  `app/app-shell.tsx` (layout), `features/tabs/tab-bar.tsx`,
  `features/request-editor/url-bar.tsx` and `method-style.ts`,
  `features/response-viewer/response-summary.tsx` and `status-style.ts`,
  `components/ui/input.tsx` and `alert-dialog.tsx` (hand-written in the
  shadcn style), and `lib/utils/format.ts`.
  Task 0015 added themes: `app/theme.ts` and `app/initial-theme.ts`,
  `features/settings/ui-store.ts` and `appearance.tsx`, and `UiSettings` in
  the Rust settings modules.
  Task 0016 added the request editor in `features/request-editor/`:
  `request-editor.tsx` (section tabs), `url-sync.ts` (params ↔ URL),
  `key-value-table.tsx`, `multipart-table.tsx`, `headers-section.tsx` with
  `auto-headers.ts`, `body-section.tsx`, `auth-section.tsx`,
  `option-menu.tsx`, `body-types.ts`, `pick-file.ts`; the controlled
  `components/editor/code-editor.tsx` with `highlight.ts`; and
  `app/use-app-info.ts`.
  Task 0017 replaced `response-summary.tsx` with the response viewer in
  `features/response-viewer/` (`response-viewer.tsx`, `response-body.tsx`,
  `response-headers.tsx`, `response-actions.tsx`, `pretty.ts`), added
  `app/split-pane.tsx` (editor / response split, share in
  `app/navigation.ts`) and `components/editor/languages.ts`.
  Task 0018 added the collections sidebar in `features/collections/`
  (`collection-tree.tsx`, `item-menu.tsx`, `item-actions.ts`,
  `rename-input.tsx`, `delete-dialog.tsx`, `move-dialog.tsx`,
  `location-picker.tsx`, `save-dialog.tsx`, `save-tab.ts`, `tree.ts`,
  `tree-state.ts`) and `components/ui/dialog.tsx`.
  Task 0019 added the environments UI in `features/environments/`
  (`environment-list.tsx`, `environment-editor.tsx`, `editor-errors.ts`,
  `environment-picker.tsx`, `variables.ts`, `names.ts`) and `{{variable}}`
  highlighting in `components/editor/` (`variable-input.tsx` for
  single-line fields, `variables.ts` for the shared context, colors, and the
  CodeMirror extension).
  Task 0020 added environment groups (tables in `0001_initial_schema.sql`,
  ADR-0015) and, in `features/environments/`, `environment-tree.tsx`,
  `filter.ts`, and `move-environment-dialog.tsx`; `scripts/db-fresh.mjs`
  (`pnpm db:fresh`) resets the local database.
  Task 0021 added the history list in `features/history/`
  (`history-list.tsx`, `history-view.ts`).
  Task 0022 added `components/editor/folding.ts`, `app/empty-tab.tsx`, and
  `lib/utils/shortcut.ts`.
  Task 0023 added `components/ui/switch.tsx` and, in `features/settings/`,
  `http-settings.tsx`, `tls-banner.tsx`, `timeout.ts`, `settings-nav.tsx`,
  `settings-view.tsx`, `settings-layout.tsx`, `shortcut-list.ts`, and
  `pages/` (settings pages shown in the main area); `src-tauri/src/menu.rs`
  (macOS menu: Cmd+W closes the active tab) and
  `features/tabs/close-tab-shortcut.ts`.
  Task 0024 added `db/data.rs` and `commands/data.rs` (Rust),
  `lib/ipc/commands/data.ts`, `features/settings/data-store.ts`, and the
  Editor and Data pages in `features/settings/pages/`.
  Task 0025 filled `features/import-export/` (cURL paste / import / copy,
  collection export / import UI) and added
  `features/collections/collections-add-menu.tsx`.
  Task 0026 added `features/drag/` (`use-pointer-drag.ts`,
  `drag-preview.tsx`) and `features/collections/tree-drop.ts`,
  `tree-drag-context.ts`.
  Task 0027 added `lib/toast.ts`, `components/ui/toaster.tsx`,
  `app/error-toasts.ts`, and in `features/response-viewer/`
  `request-error.tsx`, `error-text.ts`, `attempted-address.ts`; it removed
  `features/import-export/tab-notice.tsx` and `collections-notice.tsx`.
  Task 0028 removed the theme button from the activity bar and made
  interface text non-selectable (`index.css`).
  Task 0029 added `branding/` (brand assets), `.github/workflows/release.yml`,
  `scripts/licenses.mjs`, `THIRD_PARTY_LICENSES.md`, and
  `components/brand/banqeer-mark.tsx`.
  Task 0030 wrote the product name in lowercase ("banqeer") and signs
  macOS builds ad hoc.
  Task 0031 added `.github/workflows/checks.yml` (checks on pull requests).
  Task 0033 added `codecs/postman.rs` (+ `postman_tests.rs`),
  `models/postman.rs`, `lib/ipc/commands/postman.ts`, `schemas/postman.ts`,
  `features/import-export/postman-files.ts`, and the Settings page
  `pages/import-export-page.tsx`.
  Task 0034 added `codecs/openapi.rs` (+ `openapi_tests.rs`),
  `models/openapi.rs`, `lib/ipc/commands/openapi.ts`, `schemas/openapi.ts`,
  and `features/import-export/openapi-files.ts`.
  Task 0036 added `migrations/0002_descriptions_and_examples.sql`,
  `components/markdown/` (`markdown-field.tsx`, `markdown-view.tsx`), and
  `features/collections/description-dialog.tsx`, and `src-tauri/src/app_dirs.rs`
  (development builds use `<identifier>.dev` folders).
  Task 0037 added `features/examples/` (store, `Save as example` button,
  examples list and viewer), `db/examples.rs`, `commands/examples.rs`, and
  `models/example.rs`.
  Task 0038 moved collection files to version 2 and made the Postman and
  OpenAPI codecs carry descriptions and examples.
  Task 0040 added `src-tauri/src/workspaces.rs` (registry),
  `commands/workspaces.rs`, `models/workspace.rs`, `features/workspaces/`
  (store, switcher, name dialog), and `pages/workspaces-page.tsx`. Data
  folder: `banqeer.db` (Default workspace and shared settings),
  `workspaces.json`, and `workspaces/<id>.db`.
  Task 0041 added `src-tauri/src/update.rs`, `features/updates/` (store,
  one-time question), toast actions, and the About → Updates card.
  `src-tauri/src/window_size.rs` sizes the main window for its screen at
  start (smaller on Windows, at most 85 % of the screen); the window is
  created hidden and shown once sized.
- `src-tauri/tests/ipc_fixtures.rs` writes `fixtures/ipc/*.json`.
- Template files not taken: `README.md`, `.vscode/`, `public/` (Vite/Tauri
  logos), `src/App.tsx`, `src/App.css`, `src/assets/`,
  `src-tauri/.gitignore` (merged into the root `.gitignore`).
- `src-tauri/icons/` holds the app icons, generated from
  `branding/png/app-icon/banqeer-app-icon-1024.png` with `pnpm tauri icon`.
- App identifier: `dev.banqeer.desktop`; data and cache directories on macOS
  are `~/Library/Application Support/dev.banqeer.desktop` and
  `~/Library/Caches/dev.banqeer.desktop`.
