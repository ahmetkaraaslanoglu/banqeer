# 0014. Environment groups with inherited variables

- Status: Accepted (storage amended by 0015: the tables are in `0001`)
- Date: 2026-12-05

## Context

The user tests API integrations for about 200 institutions, each with
several logins (for example five tokens for one institution, three for
another). A flat environment list becomes hard to use at that size, and
values shared by one institution's logins (base URL, client id) have to be
repeated in every environment. The user asked (2026-12-05) for groups of
environments, with variables a group shares with its environments.
ADR-0007 resolves variables only from the selected environment and rules
out global or collection variables in the MVP; environment names are
globally unique (`environments.name UNIQUE`). This ADR extends both, with
the user's approval.

## Decision

- **Groups:** an environment group has a name (unique among groups,
  case-sensitive, stored trimmed) and its own variables (same shape and
  rules as environment variables: key grammar, unique keys, `isSecret`,
  `enabled`). Groups are one level deep (no nested groups).
- **Membership:** an environment belongs to at most one group
  (`group_id`, `NULL` = ungrouped). Existing environments become ungrouped.
  Environment names are unique within their group (and among ungrouped
  environments), not globally, so every institution can have "Admin".
- **Active environment:** unchanged; one environment (grouped or not) is
  active. A group cannot be active by itself.
- **Resolution (amends ADR-0007):** Rust builds the variable set for an
  environment as its group's enabled variables, then its own enabled
  variables on top (the environment wins on the same key). A disabled
  environment variable does not hide the group's value. Still single pass,
  still only in Rust; `http_execute` and `curl_export` keep their inputs.
- **Deletion:** deleting a group deletes its environments and all their
  variables (the UI confirms with the counts). Deleting the active
  environment leaves none active, as before.
- **Storage:** a new append-only migration adds `environment_groups` and
  `environment_group_variables` and an `environments.group_id` column
  (`ON DELETE CASCADE`). The name uniqueness moves from `UNIQUE(name)` to a
  unique index on `(COALESCE(group_id, ''), name)`; this needs the SQLite
  table-rebuild procedure (foreign keys off for the migration, data copied,
  `foreign_key_check` afterwards). Variables and history links are kept.
- **IPC:** `Environment` gains `groupId: string | null`; new type
  `EnvironmentGroup { id, name, variables }`; new commands
  `environment_group_list`, `environment_group_save`,
  `environment_group_delete`. `environment_save` moves an environment when
  `groupId` changes (placed last in the target).
- **Secrets:** group variables follow ADR-0008 (plaintext in SQLite,
  masked in the UI, never in previews or logs).

## Alternatives considered

- **Folders only (no group variables):** simpler, but shared values are
  repeated in every environment; the user chose inheritance.
- **Nested groups:** more flexible, but resolution order and the UI get
  harder to predict; one level covers "institution → logins".
- **Global variables:** one shared layer for everything; does not model
  per-institution values.
- **Keeping names globally unique:** no table rebuild, but forces names
  like "Buca Admin", "ABB Admin" in every group.
- **Tags instead of groups:** flexible filtering, but no clear owner for
  shared values.

## Consequences

- `mvp.md` "Environments and variables" gains groups with shared
  variables; ADR-0007's "no global or collection-level variables" still
  holds.
- One new migration with a table rebuild and migration tests; new IPC
  commands, types, and fixtures; `load_variables` merges two layers.
- The sidebar becomes a tree with a filter field; the picker gains search.
- Environment import/export (not in the MVP) will have to carry groups.
