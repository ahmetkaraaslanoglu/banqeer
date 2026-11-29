# Banqeer

A lightweight, local-first desktop API client for developers.

Banqeer covers the core workflows of tools like Postman and Insomnia (building
requests, organizing them into collections, switching environments, and
inspecting responses) without accounts, a hosted backend, or cloud sync. Your
data stays on your machine.

> **Status: pre-development.** This repository currently contains only project
> documentation and AI-assisted engineering configuration. There is no
> application code yet.

## Planned MVP

- HTTP request builder (GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS)
- Query parameters, headers, and JSON / raw / form-urlencoded / multipart / binary bodies
- Response viewer
- Collections and folders
- Environments and variables
- Basic, Bearer, and API Key authentication
- Global HTTP settings (timeout, redirects, TLS verification)
- Save responses to a file and show them in your file manager
- Request history and replay
- Multiple request tabs
- cURL import/export and collection import/export
- Local persistence

Full scope: [docs/product/mvp.md](docs/product/mvp.md)

## Privacy and secrets

Everything is stored in a local SQLite database on your machine. In the MVP,
credentials you enter (API keys, tokens, passwords) are stored **in plaintext**
in that database. This is a deliberate first-version choice; integration with
the OS credential store is planned for Version 2. See
[ADR-0008](docs/architecture/decisions/0008-secret-handling.md).

## Planned technology

| Layer | Choice |
| --- | --- |
| Desktop shell | Tauri 2 |
| Frontend | React, TypeScript, Tailwind CSS, shadcn/ui |
| Frontend state / validation | Zustand, Zod |
| Editors | CodeMirror 6 |
| Native core | Rust, reqwest |
| Storage | SQLite via SQLx |
| Tests | Vitest, Rust tests |

Rationale: [docs/architecture/decisions/](docs/architecture/decisions/)

## Documentation

- [Product MVP](docs/product/mvp.md)
- [System overview](docs/architecture/system-overview.md)
- [Folder structure](docs/architecture/folder-structure.md)
- [Database schema](docs/architecture/database-schema.md)
- [IPC contracts](docs/architecture/ipc-contracts.md)
- [Planned dependencies](docs/architecture/dependencies.md)
- [Architecture decisions](docs/architecture/decisions/)
- [AI agent workflow](docs/agents/workflow.md)

## Development with Claude Code

This project is developed with Claude Code using a small set of project
subagents (`.claude/agents/`). See [docs/agents/workflow.md](docs/agents/workflow.md).

## License

MIT (a `LICENSE` file will be added when the repository is created).
