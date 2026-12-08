# 0001. Initial technology stack

- Status: Accepted
- Date: 2026-11-26

## Context

banqeer is a cross-platform desktop API client that must stay lightweight and
local-first. It needs a native layer that can send arbitrary HTTP requests
without browser restrictions and store data locally.

## Decision

| Concern | Choice |
| --- | --- |
| Desktop shell | Tauri 2 |
| UI framework | React with TypeScript |
| Styling / components | Tailwind CSS, shadcn/ui |
| Frontend state | Zustand |
| Validation | Zod |
| Code editors (request and response) | CodeMirror 6 |
| Native language | Rust |
| HTTP execution | reqwest, executed in Rust |
| Database | SQLite |
| Database access | SQLx (from Rust only) |
| Frontend tests | Vitest |
| Native tests | Rust built-in tests (`cargo test`) |

## Alternatives considered

- **Electron:** larger install and memory footprint, contrary to "lightweight".
- **Sending requests from the webview (fetch):** subject to CORS and forbidden
  header restrictions; unsuitable for an API client.
- **tauri-plugin-sql from the frontend:** would put SQL in the webview; we keep
  persistence behind Rust commands instead.
- **Monaco editor:** heavier than CodeMirror 6.

## Consequences

- Two languages (TS and Rust) and an IPC boundary that must be documented
  (`ipc-contracts.md`) and validated on both sides.
- Open details (package manager, TLS backend, type generation, SQLx query
  mode) are tracked in `system-overview.md` under "Open technical questions"
  and will be settled by follow-up ADRs.
- No technology is installed until the implementation phase starts.
