# 0001. Project bootstrap

- Status: Done
- Assigned agent: senior-implementer (cross-layer: TS, Rust, Tauri config)
- Related ADRs: 0001, 0002, 0004, 0005, 0006, 0008, 0009, 0011, 0012
- Related docs: `docs/architecture/folder-structure.md`,
  `docs/architecture/dependencies.md`, `docs/architecture/ipc-contracts.md`

## Goal

Turn the documentation-only repository into a running, empty Tauri 2 app with
the approved stack installed, the agreed folder layout, working test and lint
commands, and one end-to-end IPC call that proves the contract pipeline
(Zod ↔ serde ↔ fixtures). No product features.

## Scope

In scope:
- Scaffold Tauri 2 + React + TypeScript (Vite) with pnpm, merged into the
  existing repository without touching `docs/`, `.claude/`, `CLAUDE.md`,
  `README.md` (scaffold into a temporary folder, then move files in).
- Install the dependencies listed in `docs/architecture/dependencies.md`
  (exact versions recorded in that file afterwards).
- Tailwind CSS v4 + shadcn/ui initialized; one shadcn component (`button`)
  added to prove the setup.
- Folder skeleton from `folder-structure.md`: frontend `app/`, `features/*`,
  `components/ui`, `components/editor`, `lib/ipc`, `lib/utils`; Rust modules
  `commands`, `http`, `codecs`, `db`, `models`, `state.rs`, `error.rs`,
  `variables.rs` as empty or near-empty modules (no feature logic).
- `AppError` (Rust, `thiserror`, serde) and its Zod schema.
- `lib/ipc/client.ts`: `invoke` wrapper that validates results and errors with
  Zod.
- One command `app_info` → `{ name: string; version: string }`, called by the
  app shell and shown in the window, to prove IPC end to end.
- Contract fixture pipeline: a Rust test writes `fixtures/ipc/app_info.json`
  and `fixtures/ipc/app_error.json` (one value per error code); a Vitest test
  parses them with the Zod schemas.
- App shell: an empty layout (sidebar placeholder, main area) with the
  `app_info` line. No real feature UI.
- Security configuration: CSP in `tauri.conf.json`; `capabilities/default.json`
  with `core:default`, `dialog:allow-open`, `dialog:allow-save` only; plugins
  `dialog`, `opener` (Rust-side only), `log` registered.
- Startup: resolve app data and cache directories; open `banqeer.db` with the
  agreed pragmas; run `sqlx::migrate!()` over an empty `migrations/` folder;
  create/empty `responses/` in the cache directory (body store startup
  cleanup). If an empty migration folder is rejected by SQLx, add a single
  no-op migration `0001_init.sql` containing only a comment and note it here.
- Tooling: TypeScript strict, ESLint + Prettier, Vitest (jsdom),
  `rustfmt`, `clippy`. pnpm scripts: `dev`, `build`, `test`, `typecheck`,
  `lint`, `format`.
- `.gitignore` (node_modules, dist, target, `.env*`, `.idea/workspace.xml`),
  `LICENSE` (MIT).
- Verify and record the open bootstrap questions:
  - Q13 Tailwind v4 + shadcn/ui with Vite + Tauri
  - Q16 CSP compatible with CodeMirror (mount an empty CodeMirror editor once
    in the shell to check, then keep or remove it)
  - Q7 exact `reqwest` TLS feature flags (rustls + platform roots)
  - Confirm `tauri_plugin_opener::reveal_item_in_dir` exists in the installed
    version.
  Results go into `system-overview.md` (open questions table) and
  `dependencies.md`.

Out of scope:
- Any database tables or migrations with schema (task 0002).
- HTTP engine, body store logic beyond startup cleanup, variables, auth,
  codecs, any feature UI.
- CI workflows, release/signing, auto-update.
- `git init` / commits (the user decides).

## Specification

- Node package manager: pnpm (Corepack). Rust: stable toolchain.
- Folder and file names exactly as in `folder-structure.md`. Deviations caused
  by the official scaffold are listed in that file.
- `app_info` follows `ipc-contracts.md` conventions and is added to that
  document under a new "App" section.
- No `any` in TypeScript. No `unwrap()` in non-test Rust except on documented
  invariants.
- Nothing is logged except startup steps (no request data exists yet).

## Files expected to change

- `package.json`, `pnpm-lock.yaml`, `tsconfig*.json`, `vite.config.ts`,
  `index.html`, `components.json`, ESLint/Prettier configs (create)
- `src/**` skeleton (create)
- `src-tauri/**` (create): `Cargo.toml`, `Cargo.lock`, `tauri.conf.json`,
  `capabilities/default.json`, `build.rs`, `icons/`, `migrations/`, `src/**`
- `fixtures/ipc/*.json` (create)
- `.gitignore`, `LICENSE` (create)
- `docs/architecture/dependencies.md`, `folder-structure.md`,
  `system-overview.md`, `ipc-contracts.md` (modify: record versions, results,
  `app_info`)
- `README.md` (modify: development setup section)

Changes outside this list require stopping and asking the main session.

## Constraints

- Only dependencies in `docs/architecture/dependencies.md`. Anything else:
  stop and ask.
- Must not change: accepted ADRs, `.claude/`, `CLAUDE.md` rules, MVP scope.
- The app makes no network calls (there is no feature yet).

## Acceptance criteria

- [ ] `pnpm install` succeeds on a clean checkout with the committed lockfile.
- [ ] `pnpm tauri dev` opens a Banqeer window showing the empty shell and the
      app name and version received through `app_info`.
- [ ] On first start, `banqeer.db` is created in the app data directory with
      WAL mode and foreign keys on; migrations run without error.
- [ ] On start, `<app cache dir>/responses/` exists and is empty.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` pass.
- [ ] `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test` pass
      (run in `src-tauri/`).
- [ ] Contract test: changing a field name in the Rust `AppInfo` struct makes
      the Vitest fixture test fail (checked once manually, then reverted).
- [ ] A Zod-invalid IPC result is reported as an `internal` `AppError` by
      `lib/ipc/client.ts` (unit test).
- [ ] Webview capabilities contain only `core:default`, `dialog:allow-open`,
      `dialog:allow-save`; no `opener:*`, no `fs:*`, no `http:*`.
- [ ] CSP is set and the shell plus an empty CodeMirror editor run without CSP
      violations in the devtools console.
- [ ] `pnpm tauri build` produces a bundle on the developer's OS (macOS).
- [ ] Q7, Q13, Q16 and the opener API check are recorded in the docs.
- [ ] `docs/architecture/dependencies.md` lists the installed versions.

## Validation commands

```bash
pnpm install
pnpm typecheck && pnpm lint && pnpm test
(cd src-tauri && cargo fmt --check && cargo clippy -- -D warnings && cargo test)
pnpm tauri dev     # manual check
pnpm tauri build   # manual check
```

## Notes for the reviewer

- Scaffold merge must not overwrite `README.md`, `CLAUDE.md`, `docs/`,
  `.claude/`.
- Check capabilities and CSP carefully; they are the security baseline for
  every later task.
- Check that no feature logic slipped into the skeleton modules.
