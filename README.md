<p align="center">
  <img src="branding/png/app-icon/banqeer-app-icon-256.png" width="128" height="128" alt="banqeer app icon" />
</p>

<h1 align="center">banqeer</h1>

<p align="center">
  A lightweight, local-first desktop API client.<br />
  No account, no telemetry, no cloud sync. Your data stays on your machine.
</p>

<p align="center">
  <a href="https://github.com/ahmetkaraaslanoglu/banqeer/releases/latest">Download</a> ·
  <a href="https://github.com/ahmetkaraaslanoglu/banqeer/issues">Report an issue</a> ·
  <a href="LICENSE">MIT License</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshot-dark.png" />
  <img src="docs/assets/screenshot-light.png" alt="banqeer: a request in the editor with its JSON response" />
</picture>

---

banqeer covers the everyday work of tools like Postman and Insomnia
(building requests, organizing them into collections, switching
environments, and inspecting responses) in a small, fast native app for
macOS, Windows, and Linux.

## Features

- **Requests:** GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS; query
  parameters, headers, and JSON / raw / form-urlencoded / multipart / binary
  bodies.
- **Auth:** Basic, Bearer token, and API key.
- **Responses:** status, time, and size; pretty JSON with folding; headers;
  save the body to a file.
- **Collections and folders** with drag and drop.
- **Environments and variables** (`{{name}}`), with groups that share
  variables across environments.
- **History** of sent requests, with replay.
- **Tabs** that are restored when you reopen the app.
- **cURL** import and "Copy as cURL"; collection import and export (JSON).
- **Document your API:** markdown descriptions for requests, folders, and
  collections (the Docs tab), and responses saved as examples.
- **Workspaces:** separate places on one device (for example Work and
  Personal), each with its own collections, environments, history, and tabs.
- **Update check:** on demand in Settings → About, or once a day if you turn
  it on.
- **Bring your collections:** Postman (v2.1) and OpenAPI (3.0 / 3.1, YAML or
  JSON) import and export, under Settings → Import & export.
- **Settings:** timeout, redirects, TLS verification, editor options, light
  and dark themes.

## Install

Download the file for your system from the
[latest release](https://github.com/ahmetkaraaslanoglu/banqeer/releases/latest).

| System                | File                                        |
| --------------------- | ------------------------------------------- |
| macOS (Apple Silicon) | `banqeer_x.y.z_aarch64.dmg`                 |
| macOS (Intel)         | `banqeer_x.y.z_x64.dmg`                     |
| Windows 10 / 11       | `banqeer_x.y.z_x64-setup.exe` or `.msi`     |
| Linux                 | `.AppImage`, `.deb` (Ubuntu / Debian), `.rpm` (Fedora) |

The builds are not notarized by Apple or signed for Windows yet, so the
first launch needs one extra step:

- **macOS:** open the `.dmg` and drag banqeer to Applications. Open it
  once; macOS says it cannot verify the developer. Go to **System
  Settings → Privacy & Security**, scroll down, and click **Open Anyway**
  next to banqeer, then confirm. You only do this once.

  If macOS says banqeer **"is damaged and can't be opened"**, it is not
  damaged:
  click **Cancel**, then run this once in Terminal and open it again:

  ```bash
  xattr -cr /Applications/banqeer.app
  ```

- **Windows:** if SmartScreen shows "Windows protected your PC", click
  **More info**, then **Run anyway**.
- **Linux:** for the AppImage, make it executable
  (`chmod +x banqeer_*.AppImage`) and run it. banqeer needs
  `webkit2gtk-4.1` (Ubuntu 22.04+, Fedora 38+).

## Privacy

Everything is stored in a local SQLite database on your computer. Requests
go only to the servers you send them to. banqeer itself connects to the
internet only to check for updates: when you click **Check now** in
Settings → About, or once a day if you turned on the automatic check. It
asks GitHub for the latest version and sends nothing else.

Credentials you enter (API keys, tokens, passwords) are stored **in plain
text** in that local database in this version. Integration with the
operating system's credential store is planned. See
[ADR-0008](docs/architecture/decisions/0008-secret-handling.md).

## Development

Requirements: Node.js 22+, pnpm (through Corepack), the Rust toolchain, and
the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your
system.

```bash
corepack enable
pnpm install
pnpm tauri dev
```

| Command                                                         | What it does                                       |
| --------------------------------------------------------------- | -------------------------------------------------- |
| `pnpm tauri dev`                                                | Run the app with hot reload                        |
| `pnpm tauri build`                                              | Build installers for your system                   |
| `pnpm typecheck && pnpm lint && pnpm test`                      | Frontend checks and tests                          |
| `cd src-tauri && cargo clippy --all-targets -- -D warnings && cargo test` | Rust checks and tests                     |
| `pnpm db:fresh`                                                 | Delete the local database (development only)       |
| `pnpm licenses:generate`                                        | Regenerate `THIRD_PARTY_LICENSES.md`               |

**Branches:** work happens on `task/*` branches merged into `development`;
`main` holds released versions only.

Development builds (`pnpm tauri dev`) keep their data in a separate
`dev.banqeer.desktop.dev` folder, so they never touch an installed banqeer.

**Releasing:** set the version in `package.json`, `src-tauri/Cargo.toml`,
and `src-tauri/tauri.conf.json`, merge `development` into `main`, then tag
`main` (for example `v1.0.1`) and push the tag. GitHub Actions builds every
platform and creates a draft release to review and publish.

### Built with

Tauri 2, React, TypeScript, Tailwind CSS, CodeMirror 6, Rust, reqwest, and
SQLite (SQLx). Third-party licenses:
[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

## Documentation

- [Product scope](docs/product/mvp.md)
- [System overview](docs/architecture/system-overview.md)
- [Folder structure](docs/architecture/folder-structure.md)
- [Database schema](docs/architecture/database-schema.md)
- [IPC contracts](docs/architecture/ipc-contracts.md)
- [Architecture decisions](docs/architecture/decisions/)
- [Brand assets](branding/README.md)
- [AI agent workflow](docs/agents/workflow.md): this project is developed
  with Claude Code.

## License

[MIT](LICENSE) © Ahmet Karaaslanoğlu
