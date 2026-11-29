# 0012. Tooling and platform targets

- Status: Accepted
- Date: 2026-11-27

## Context

Open questions Q1 (package manager), Q13 (Tailwind/shadcn setup), and Q15
(supported platforms).

## Decision

- **pnpm** as the package manager; the lockfile is committed.
- Vite + React + TypeScript (strict), as in the Tauri 2 React template.
- Tailwind CSS v4 through its Vite plugin, shadcn/ui on top; compatibility is
  verified at bootstrap (Q13 stays open until then).
- Targets: macOS 10.15+, Windows 10 and 11 (WebView2), Linux distributions with
  `webkit2gtk-4.1` (e.g. Ubuntu 22.04+, Fedora 38+).
- Planned dependencies and their reasons: `docs/architecture/dependencies.md`.

## Alternatives considered

- **npm:** zero setup, but slower and with a less strict dependency layout.
- **Bun / Yarn:** less common in Tauri documentation and tooling.
- **Older Linux (webkit2gtk-4.0):** not supported by Tauri 2.

## Consequences

- Contributors need pnpm (via Corepack) and the Rust toolchain plus the Tauri
  system prerequisites for their OS.
- The release smoke test covers all three platforms.
