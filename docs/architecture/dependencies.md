# Planned Dependencies

Status: **Approved for bootstrap** (2026-11-27). Installed in task 0001
(bootstrap); the installed versions and feature flags are recorded in
"Installed versions" below. Any dependency not listed here still needs
approval (CLAUDE.md rule 6).

Rule of thumb: a dependency is added only when it removes real code or risk
(security, platform differences, parsing edge cases). Small utilities that are
easy to write are written.

## Rust (`src-tauri/Cargo.toml`)

### Approved in ADR-0001

| Crate | Purpose | Notes |
| --- | --- | --- |
| `tauri` (2.x) | Desktop shell, IPC | |
| `reqwest` | HTTP execution | Features: rustls TLS with platform certificate roots, `gzip`, `brotli`, `deflate`, `multipart`, `stream`. Exact flag names verified at bootstrap (Q7) |
| `sqlx` | SQLite access, migrations | Features: `sqlite`, `runtime-tokio`, `migrate`, `macros` (only for `migrate!`; queries are runtime-checked) |

### Additional, proposed

| Crate | Why it is needed | Alternatives considered |
| --- | --- | --- |
| `serde`, `serde_json` | IPC types, JSON columns | Required by Tauri anyway |
| `tokio` | `spawn` + `AbortHandle` for cancellation, `time`, async file IO | Already in the tree via Tauri; a direct dependency makes the used features explicit. `tokio-util` `CancellationToken` rejected: not needed with `AbortHandle` |
| `thiserror` | `AppError` enum with little boilerplate | Hand-written `Display` impls: more code, same result |
| `uuid` (`v7`, `serde`) | Time-ordered entity ids | `ulid`: equivalent, less familiar format; UUID v4: not sortable |
| `tauri-plugin-dialog` | Native open/save dialogs for body files, response save, import/export | None realistic inside Tauri |
| `tauri-plugin-opener` | `reveal_item_in_dir` for "Show in Folder" with file selection on macOS/Windows and the freedesktop FileManager1 interface on Linux | Hand-written per-OS `open -R` / `explorer /select,` / D-Bus calls: more code and more platform bugs |
| `tauri-plugin-log`, `log` | File logging to the app log directory | `tracing`: more capable than needed for the MVP |
| `shell-words` | Splitting cURL commands with shell quoting rules | Own tokenizer: quoting and escaping edge cases are easy to get wrong |
| `encoding_rs` | Decoding text bodies with a declared non-UTF-8 charset | Already in the tree via reqwest; UTF-8 only would garble legacy APIs |
| `percent-encoding` | Encoding query parameters while preserving existing `%XX` | Already in the tree via `url` |

### Dev-only

| Crate | Why | Alternatives |
| --- | --- | --- |
| `wiremock` | Local mock server for HTTP engine tests (delays for timeout/cancel, redirects, large bodies) | `httpmock`: similar; a hand-rolled `TcpListener` server: more test code |
| `tempfile` | Temporary files for body-file, save, and import/export tests | Manual temp dirs |

Not used: base64 crate (reqwest's `basic_auth` encodes Basic credentials),
`tauri-specta` (ADR-0005), keyring crates (ADR-0008), cookie store (out of MVP).

## Frontend (`package.json`, pnpm)

### Approved in ADR-0001

`react`, `react-dom`, `typescript`, `tailwindcss`, shadcn/ui (generated
components and their runtime deps: Radix primitives, `class-variance-authority`,
`clsx`, `tailwind-merge`, `lucide-react`), `zustand`, `zod`, CodeMirror 6
packages, `vitest`.

### Additional, proposed

| Package | Why it is needed | Notes |
| --- | --- | --- |
| `vite`, `@vitejs/plugin-react` | Dev server and build used by the Tauri React template | Standard scaffold |
| `@tailwindcss/vite` | Tailwind v4 integration with Vite | Verify at bootstrap (Q13) |
| `@tauri-apps/api` | `invoke` | Used only in `src/lib/ipc` |
| `@tauri-apps/plugin-dialog` | Open/save dialogs from the frontend | |
| `@codemirror/state`, `@codemirror/view`, `@codemirror/commands`, `@codemirror/language`, `@codemirror/lang-json`, `@codemirror/lang-xml`, `@codemirror/lang-html` | Editors and highlighting | Only languages needed for bodies |
| `sonner` | Toasts (shadcn/ui's toast component) | Added through shadcn |

### Dev-only

| Package | Why |
| --- | --- |
| `@tauri-apps/cli` | `tauri dev` / `tauri build` |
| `@testing-library/react`, `@testing-library/user-event`, `jsdom` | Component tests in Vitest |
| ESLint + Prettier (exact packages at bootstrap) | Lint and formatting; confirm config at bootstrap |

## Installed versions (task 0001, 2026-11-27)

Resolved from `src-tauri/Cargo.lock` and `pnpm-lock.yaml`. Manifests use
caret/tilde ranges; the lockfiles pin these exact versions. Tauri packages are
kept on matching minor lines (crate `tauri` 2.12 ↔ `@tauri-apps/api` 2.12 ↔
`@tauri-apps/cli` 2.12; `tauri-plugin-dialog` 2.8 ↔
`@tauri-apps/plugin-dialog` 2.8).

Toolchain used: rustc/cargo 1.100.0 (stable), Node 22.21.0, pnpm 10.23.0
(`packageManager` field in `package.json`), macOS 15.6.

### Rust

| Crate | Version | Features / notes |
| --- | --- | --- |
| `tauri` | 2.12.7 | default |
| `tauri-build` (build) | 2.7.6 | |
| `tauri-plugin-dialog` | 2.8.4 | pulls `tauri-plugin-fs` 2.7.1 transitively; no `fs:*` permission is granted |
| `tauri-plugin-opener` | 2.7.3 | Rust-side only; `tauri_plugin_opener::reveal_item_in_dir` confirmed |
| `tauri-plugin-log` | 2.10.2 | |
| `log` | 0.4.35 | |
| `serde` | 1.0.229 | `derive` |
| `serde_json` | 1.0.154 | |
| `thiserror` | 2.0.21 | |
| `tokio` | 1.54.1 | `rt`, `time`, `fs`, `io-util`, `sync`, `macros`; only `#[tokio::test]` so far |
| `uuid` | 1.29.3 | `v7`, `serde`; not used yet |
| `reqwest` | 0.13.5 | not used yet; default features (`default-tls` = `rustls`, `charset`, `http2`, `system-proxy`) + `gzip`, `brotli`, `deflate`, `multipart`, `stream` (Q7) |
| `sqlx` | 0.9.1 | `default-features = false`; `sqlite`, `runtime-tokio`, `migrate`, `macros` |
| `shell-words` | 1.1.1 | not used yet |
| `encoding_rs` | 0.8.44 | not used yet |
| `percent-encoding` | 2.3.2 | not used yet |
| `wiremock` (dev) | 0.6.5 | not used yet |
| `tempfile` (dev) | 3.27.0 | |

TLS stack resolved by `reqwest` 0.13: `rustls` 0.23.46 with the `aws-lc-rs`
provider and `rustls-platform-verifier` 0.7.1.

Not used by application code yet (installed now so versions are fixed at
bootstrap): `reqwest`, `uuid`, `shell-words`, `encoding_rs`,
`percent-encoding`, `wiremock`; `tokio` is used only by `#[tokio::test]` so far.
Cargo 1.100 prints `unused dependency` warnings for `reqwest` and
`shell-words` only (its lint does not flag every unused crate). These are
manifest warnings, not compiler warnings; `cargo clippy -- -D warnings`
passes. They disappear when the tasks that use the crates land.

### Frontend

| Package | Version |
| --- | --- |
| `react`, `react-dom` | 19.3.1 |
| `@tauri-apps/api` | 2.12.5 |
| `@tauri-apps/plugin-dialog` | 2.8.4 |
| `zod` | 4.6.7 (`jitless` mode, see Q16 in `system-overview.md`) |
| `zustand` | 5.1.0 |
| `tailwindcss`, `@tailwindcss/vite` (dev) | 4.3.5 |
| shadcn/ui runtime: `radix-ui` | 1.8.1 (added by `shadcn add button`) |
| `class-variance-authority` | 0.7.1 |
| `clsx` | 2.1.1 |
| `tailwind-merge` | 3.7.1 |
| `lucide-react` | 1.82.0 (not used yet) |
| `@codemirror/state` | 6.7.6 |
| `@codemirror/view` | 6.44.2 |
| `@codemirror/commands` | 6.11.2 |
| `@codemirror/language` | 6.13.1 |
| `@codemirror/lang-json` | 6.0.2 |
| `@codemirror/lang-xml` | 6.1.0 |
| `@codemirror/lang-html` | 6.4.12 |

`sonner` is not installed yet; it is added with the shadcn toast component when
a task needs it.

Dev-only:

| Package | Version | Notes |
| --- | --- | --- |
| `@tauri-apps/cli` | 2.12.6 | |
| `typescript` | 6.0.3 | template's `~6.0` line; 7.x not adopted (typescript-eslint support) |
| `vite` | 8.4.0 | |
| `@vitejs/plugin-react` | 6.3.0 | |
| `@types/react` / `@types/react-dom` | 19.3.3 / 19.3.0 | types for React (from the template) |
| `vitest` | 5.1.2 | jsdom environment |
| `jsdom` | 31.0.1 | |
| `@testing-library/react` | 16.3.3 | |
| `@testing-library/dom` | 10.4.2 | required peer dependency of `@testing-library/react` |
| `@testing-library/user-event` | 14.6.13 | |
| `eslint` | 10.16.0 | ESLint packages chosen at bootstrap |
| `@eslint/js` | 10.0.1 | |
| `typescript-eslint` | 8.74.0 | `strict` config |
| `eslint-plugin-react-hooks` | 7.1.1 | |
| `eslint-plugin-react-refresh` | 0.5.8 | |
| `globals` | 17.14.0 | |
| `prettier` | 3.10.1 | |

Not installed: `@types/node` (the Vite config works without it),
`@testing-library/jest-dom`, `tw-animate-css`. The scaffold's
`@tauri-apps/plugin-opener` (frontend) and `opener:default` permission were
removed: the opener is Rust-only.
