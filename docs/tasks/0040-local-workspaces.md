# 0040. Local workspaces

- Status: In review
- Assigned agent: senior-implementer (state, IPC, UI)
- Related ADRs: 0009, 0016, 0017, 0020, 0021
- Related docs: `docs/architecture/ipc-contracts.md#workspaces`

## Goal

Separate workspaces ("Work", "Personal", …) on one machine, each its own
database file, switched from the sidebar and managed in Settings
(ADR-0021). Targets v1.3.0.

## Scope

In scope:
- Registry `workspaces.json` (created with Default on first start), the
  per-workspace pool, shared settings pool.
- Commands `workspace_list`, `workspace_create`, `workspace_rename`,
  `workspace_delete`, `workspace_switch`; Zod schemas and wrappers.
- Switching: cancel running requests, open / migrate, reload stores and
  tabs; remember the active workspace.
- Sidebar switcher and Settings → Workspaces page.
- Data page acts on the active workspace.
- Docs; `0039` set to Done.

Out of scope:
- Moving collections between workspaces; cloud linking or sync.

## Acceptance criteria

- [x] Rust tests: first start creates the registry with Default pointing
      at `banqeer.db` (existing data kept); create / rename / delete /
      switch; names required and unique; Default can't be deleted; deleting
      the active one falls back to Default; the registry survives a
      restart; settings are shared; data is not shared.
- [x] Frontend tests: switcher lists and switches; stores reload; the
      Workspaces page creates, renames, and deletes (with confirmation).
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [ ] Manual check (user): create "Personal", add a collection there,
      switch back to Default and see it is not there; restart; each
      workspace keeps its own tabs.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Implementation notes

- `AppState` keeps `settings_db` (`banqeer.db`) and the active workspace's
  pool behind a lock; commands take `state.db()` once, so one command never
  spans two workspaces. Settings commands, the theme at startup, and the
  history limit use `settings_db`.
- Workspace operations hold the registry's async mutex, write the registry
  (temporary file + rename) before swapping the pool, and close the old pool
  unless it is the settings pool.
- Startup: no registry → one is created with Default (existing data kept);
  an active workspace whose file is missing falls back to Default; an
  unreadable registry stops startup with a message (never silently replaced).
- Frontend switch: save the open tabs (`flushSession`) to the current
  workspace, call the command, then reload collections, environments, tabs,
  and history, and clear tree state and cached examples.
- "Reveal data folder" shows the active workspace's file; "Reset all data"
  resets the active workspace. Lowering the history limit prunes the active
  workspace now, others on their next send.
