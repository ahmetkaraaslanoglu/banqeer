# 0020. Environment groups with inherited variables

- Status: In review
- Assigned agent: senior-implementer (migration with a table rebuild, Rust
  resolution, IPC, React tree)
- Related ADRs: 0005, 0007, 0008, 0009, 0014
- Related docs: `docs/product/mvp.md` (Environments and variables),
  `docs/architecture/database-schema.md#environments`,
  `docs/architecture/ipc-contracts.md#environments`,
  `docs/tasks/0005-environments.md`, `docs/tasks/0019-environments.md`

## Goal

Organize many environments into groups (e.g. one per institution) whose
variables are shared by the group's environments, so a user with ~200
institutions and several logins each can find, switch, and maintain them
(ADR-0014).

## Scope

In scope:
- Group tables and per-group environment names in
  `0001_initial_schema.sql` (ADR-0015); `pnpm db:fresh`.
- Two-layer resolution in Rust (group, then environment).
- IPC: `groupId` on `Environment`, `EnvironmentGroup`, three group commands.
- Sidebar: a tree of groups and environments with a filter field; group
  editor; "Move to…" for environments.
- Picker: grouped list with search.
- Previews: inherited values say which group they come from.
- `mvp.md`, `database-schema.md`, `ipc-contracts.md`, ADR index updates.

Out of scope:
- Nested groups, drag and drop, manual reordering (placed last; a later
  drag-and-drop task).
- Duplicating a whole group.
- Environment / group import and export (Postman or own format).
- Global or collection variables.

## Specification

### Database (`src-tauri/migrations/0001_initial_schema.sql`, ADR-0015)

- `environment_groups (id TEXT PK, name TEXT NOT NULL UNIQUE, sort_order
  INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`.
- `environment_group_variables` with the columns of
  `environment_variables`, `group_id` FK → `environment_groups.id`
  `ON DELETE CASCADE`, `UNIQUE(group_id, key)`.
- `environments` gains `group_id TEXT NULL` FK → `environment_groups.id`
  `ON DELETE CASCADE`; `UNIQUE(name)` becomes a unique index on
  `(COALESCE(group_id, ''), name)`; index `(group_id, sort_order)`.
- Edited in place (no new migration, no data copy): the app is not released
  yet (ADR-0015). `scripts/db-fresh.mjs` (`pnpm db:fresh`) deletes the local
  database so the next start recreates it.

### Rust

- `models/environment.rs`: `Environment.group_id: Option<String>`;
  `EnvironmentGroup { id, name, variables }` with the same validation
  (`name`, `variables.<i>.key`, `variables.<i>.id`).
- `db/environments.rs`:
  - `list` returns `group_id`; groups sorted by `sort_order`, environments
    by `sort_order` within their group.
  - `save`: an unknown `groupId` → `not_found` (`details.field =
    "groupId"`); a changed `groupId` places the environment last in the
    target; `conflict` (`field = "name"`) for a duplicate name in the same
    group.
  - `list_groups`, `save_group` (create last / update; variables replaced
    as for environments; `conflict` on a duplicate group name),
    `delete_group` (cascades; `not_found` for an unknown id).
  - `load_variables(environment_id)`: the group's enabled variables, then
    the environment's enabled variables replacing the same keys.
- `commands/environments.rs`: `environment_group_list() ->
  EnvironmentGroup[]`, `environment_group_save { group } ->
  EnvironmentGroup`, `environment_group_delete { id } -> void`; registered
  in `lib.rs`.
- Fixtures: `environment.json` gains `groupId`; new
  `environment_group.json`.

### Frontend data

- Zod: `groupId` on `EnvironmentSchema`; `EnvironmentGroupSchema`,
  `StoredEnvironmentGroupSchema`; commands in
  `lib/ipc/commands/environments.ts`.
- Store: `groups`, loaded with environments; `saveGroup`, `removeGroup`
  (also drops its environments from the list); `save` keeps working for
  moves.
- `lookupVariable(name, environment, group)`: environment first, then the
  group; resolved results carry `source: "environment" | "group"`. Preview
  text for a group value: the value (secret masked) and "from <group>".

### Sidebar (`environment-list.tsx`, new `environment-tree` parts)

- Header: "Environments", "+" menu: "New environment", "New group".
- A filter field ("Filter environments") under the header: matches group
  or environment names (case-insensitive); a matching group shows all its
  environments, a matching environment shows its group; groups expand
  while filtering.
- Tree (`role="tree"`): groups (chevron, name, environment count; collapsed
  by default, expanded ids in memory) with their environments; ungrouped
  environments after the groups.
- Group menu (… / right-click): New environment, Edit group, Delete.
  Environment menu: Edit, Set active / Deactivate, Duplicate (same group),
  Move to…, Delete.
- New group: "New group" (first free name), then its editor opens.
  New environment in a group: first free name in that group.
- Delete group: "Delete <name>?" — "Its N environments and their variables
  are deleted too."
- Move to…: a dialog listing "No group" and every group; saves the
  environment with the new `groupId`; a name conflict is shown in the
  dialog.

### Editors

- The environment editor is shared: `kind: "environment" | "group"`; titles
  "Edit environment" / "Edit group".
- Environment editor of a grouped environment: the group's enabled
  variables appear first as read-only rows (lock icon, "From <group>"),
  values masked when secret; a row whose key the environment also defines
  is marked "Overridden".

### Picker

- A popover (not a menu) opened by the same button: a search field
  (`aria-label="Search environments"`, focused on open), then "No
  environment", then groups as headings with their environments, then
  ungrouped ones (`role="listbox"`, options with `aria-selected`); arrow
  keys move, Enter selects, Escape closes; max height with scrolling;
  "Manage environments" at the bottom. The button shows "Group / Name" for
  a grouped active environment.

## Files expected to change

- `src-tauri/migrations/0001_initial_schema.sql` (modify, ADR-0015),
  `scripts/db-fresh.mjs` (create), `package.json` (`db:fresh` script)
- `src-tauri/src/models/environment.rs`, `db/environments.rs`,
  `db/schema_tests.rs`, `commands/environments.rs`, `lib.rs`,
  `tests/ipc_fixtures.rs` (modify, with tests)
- `fixtures/ipc/environment.json` (modify), `environment_group.json`
  (create)
- `src/lib/ipc/schemas/environment.ts`, `src/lib/ipc/commands/environments.ts`
  (+ tests)
- `src/features/environments/`: `store.ts`, `variables.ts`, `names.ts`,
  `environment-list.tsx`, `environment-editor.tsx`, `editor-errors.ts`,
  `environment-picker.tsx` (+ tests); new `environment-tree.tsx`,
  `move-environment-dialog.tsx`, `filter.ts` (+ tests)
- `src/app/app-shell.tsx` (+ test) only if the resolver hook changes
- `docs/product/mvp.md`, `docs/architecture/database-schema.md`,
  `docs/architecture/ipc-contracts.md`,
  `docs/architecture/folder-structure.md`,
  `docs/architecture/decisions/0014-environment-groups.md` (status after
  the user's approval), `README.md` of decisions,
  `docs/tasks/0020-environment-groups.md`; status of `0019` set to Done

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies (radix `Popover` is in `radix-ui`).
- Applied migration `0001` is not edited.
- Resolution stays in Rust; the frontend only previews.
- Secret values never appear in previews, tooltips, logs, or error
  messages.
- Accessible names on every control.

## Acceptance criteria

- [x] Tests cover:
  - schema: same name allowed in two groups, rejected twice in one group
    and twice ungrouped; unknown group rejected; group delete cascades;
  - Rust: group validation, save / list / delete, move to another group
    (placed last), unknown group, `load_variables` merging (environment
    wins, disabled environment variable does not hide the group's,
    ungrouped environment unchanged), fixtures;
  - frontend schemas and commands; store group actions;
  - lookup and previews with the group source and masking;
  - tree: grouping, ungrouped after groups, filter, expand / collapse,
    menus, new group / new environment in a group, delete group
    confirmation text, move to;
  - editor: inherited rows, "Overridden", group editor save;
  - picker: search, keyboard, grouped options, "Group / Name" label.
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [x] Manual check (user): create groups "Buca Belediyesi" (`baseUrl`) and
      "ABB" with environments "Admin" in both, override a variable, switch
      with the picker search, send `{{baseUrl}}/anything`, restart and see
      everything kept.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- `load_variables` order: group first, environment on top.
- Tooltips and inherited rows must never show secret values.

## Implementation notes

- First implemented as a separate `0002` migration with a table rebuild;
  on the user's decision (ADR-0015) the tables moved into `0001`, `0002` and
  its data-preservation test were removed, and `pnpm db:fresh` was added.
- `db::environments` shares the variable-set code between environments and
  groups (`Owner`, static SQL per table).
- `Environment.groupId` is required by the Zod schema; serde accepts a
  missing `groupId` as `null` (an `Option` field), like `id`.
- Row clicks in the tree ignore clicks that bubble from the row's menu
  through the React portal (otherwise "Move to…" also opened the editor).
  `collections/collection-tree.tsx` has the same pattern (a menu click also
  toggles or opens the row); left for a separate fix, outside this task's
  files.
- The picker is a radix `Popover` with a combobox search field and a
  `listbox` grouped by `role="group"` sections; empty groups are not shown
  there.

