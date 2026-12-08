# 0028. Final review before release prep

- Status: In progress
- Assigned agent: main session (review), implementer (small fixes)
- Related ADRs: 0011, 0013
- Related docs: `docs/product/mvp.md`, `docs/agents/workflow.md`

## Goal

Review the finished MVP as a whole before release preparation (task 0029),
and apply the user's requests from 2026-12-08: a nicer Collections icon and
no theme button in the activity bar (the theme stays in Settings →
Appearance only).

## Scope

In scope:
- Collections icon: `Library` → `Layers` (lucide, already a dependency)
  everywhere it stands for a collection.
- Remove the activity bar theme button (ADR-0013 status line amended).
- Interface text is not selectable; fields, editors, the response body,
  response header values, error messages, and notification details stay
  selectable.
- About page: the version line under the sidebar and the "Built with" row
  are removed; links to the GitHub repository, its issues, and the license
  through a new `app_open_link` command (Rust opens a fixed page with the
  already-registered `tauri-plugin-opener`; no new dependency and no new
  capability, user approval 2026-12-08).
- Review checks run by Claude: leftover debug output, `any`, native
  `title` tooltips, `unwrap` / `expect` outside tests, logging of secrets,
  capabilities.

Out of scope:
- New features, Rust or IPC changes, new dependencies.
- Release work (icons, migration freeze, builds, README): task 0029.

## Files expected to change

- `src/app/activity-bar.tsx` (+ test), `src/app/empty-tab.tsx`,
  `src/features/collections/collection-tree.tsx`, `location-picker.tsx`
- `src/index.css`, `src/features/response-viewer/request-error.tsx`,
  `src/app/app-shell.tsx`, `src/components/ui/toaster.tsx`
- `docs/architecture/decisions/0013-themes.md` (status note),
  `docs/architecture/folder-structure.md`, this file; status of `0027` set
  to Done

## Constraints

- No new dependencies; no capability or config changes. One new IPC
  command (`app_open_link`).

## Acceptance criteria

- [x] Activity bar shows Collections (new icon), Environments, History,
      Settings; no theme button; tests updated.
- [x] Interface text cannot be selected; data areas can.
- [x] Review greps clean (see notes).
- [x] About page links call `app_open_link` with a page name only; tests
      cover the Rust mapping, the Zod-checked command, and the page.
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [ ] Manual check (user): new icon in the activity bar, tree, empty tab,
      and location picker; theme only in Settings; try selecting text in
      the sidebar (not possible) and in the response body (possible).

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Implementation notes

- `body` has `user-select: none`; `input`, `textarea`,
  `[contenteditable="true"]`, and `.cm-editor` opt back in, plus
  `select-text` on header values, error messages, the attempted address,
  and notification details.
- Review findings: no `console.log`, `TODO`, `any`, or native `title`
  tooltips in `src`; every Rust `unwrap` / `expect` is in test code; Rust
  logs carry no names, URLs, or secret values; the capability stays
  `core:default` + open / save dialogs.
