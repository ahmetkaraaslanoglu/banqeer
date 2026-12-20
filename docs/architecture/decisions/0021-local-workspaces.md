# 0021. Local workspaces

- Status: Accepted
- Date: 2026-12-20
- Related: ADR-0002 / 0017 (local-first, optional cloud), ADR-0009
  (database), ADR-0016 (data settings), ADR-0020

## Context

The user wants separate areas for unrelated work on one machine, for
example "Work" and "Personal" (user decision, 2026-12-20): each with its own
collections, environments, history, and open tabs, never mixed. Workspaces
stay local for now; cloud workspaces are not planned yet, but the design
must not block linking a workspace to the cloud later (ADR-0017).

## Decision

### Storage: one SQLite file per workspace

- Each workspace is its own database file with the full schema (the same
  migrations). Collections, folders, requests, examples, environments,
  groups, history, and the tab session belong to a workspace.
- The existing database (`banqeer.db`) becomes the **Default** workspace:
  nothing is moved or copied. New workspaces live in
  `workspaces/<workspace-id>.db` in the data folder.
- **Settings stay shared** (theme, editor, HTTP, data settings): they keep
  being read from and written to `banqeer.db`, whichever workspace is open.
- A registry, `workspaces.json` in the data folder, lists the workspaces:
  `{ version: 1, activeId, workspaces: [{ id, name, file, createdAt }] }`.
  It is created on first start with the Default workspace. Writes go
  through a temporary file and a rename.

### Identity (ready for the cloud, unused for now)

- Every workspace has a **stable UUID**, kept when it is renamed.
- Records keep UUID ids and `updated_at` (already true); any future sync
  is record by record through an API, never by copying database files, and
  secret values stay on the device (ADR-0017). Linking a workspace to the
  cloud, deletion tombstones, and conflict rules get their own ADR when
  that work starts.

### Behavior

- **Switching** opens the other file (running its migrations), makes it the
  active one, and reloads collections, environments, history, and tabs;
  each workspace restores its own open tabs. Requests still running are
  cancelled first. The choice is remembered across restarts.
- **Create:** a new, empty workspace (name required, unique ignoring case)
  that becomes active. **Rename:** any workspace, Default included.
  **Delete:** any workspace except Default, after confirmation; its file
  is deleted. Deleting the active one switches to Default first.
- **Settings → Data:** "Reset all data" and the data folder apply to the
  active workspace (settings are kept, as today).
- Development builds keep using their own `.dev` data folder (ADR-0020).

### UI

- A **workspace switcher** at the top of the sidebar (all sections except
  Settings): the active name, a menu with the other workspaces, "New
  workspace…", and "Manage workspaces…".
- **Settings → Workspaces:** the list with rename and delete, and "New
  workspace".

### IPC

`workspace_list` → `{ activeId, workspaces }`; `workspace_create { name }`,
`workspace_rename { id, name }`, `workspace_delete { id }`,
`workspace_switch { id }` → the same list. Contracts in
`ipc-contracts.md#workspaces`.

## Alternatives considered

- **One database with a `workspace_id` on every row:** easy cross-workspace
  queries, but a migration touching almost every table and a filter in
  every one of 100+ queries; one missed filter would show work data in a
  personal workspace. Natural on a multi-tenant server, not on the desktop.
- **A folder of files per workspace (Git-friendly):** strong for teams
  without a server, but a rewrite of storage; possible later.
- **Settings per workspace:** not needed now; shared settings keep the app
  predictable.

## Consequences

- `AppState` holds the shared settings pool and a swappable pool for the
  active workspace; commands get the workspace pool through an accessor.
- Moving or copying a collection to another workspace is not part of v1.3;
  it can reuse the collection-file export / import path later.
- Backing up or moving one workspace is copying its file.
