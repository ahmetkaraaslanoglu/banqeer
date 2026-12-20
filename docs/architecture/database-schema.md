# Database Schema

Status: **Accepted** (ADR-0009). Implemented by
`src-tauri/migrations/0001_initial_schema.sql` (task 0002), which follows this
document table by table and adds `CHECK (col IN (0, 1))` to boolean columns.
Schema tests: `src-tauri/src/db/schema_tests.rs`. Until the first release,
changes edit `0001` in place (ADR-0015); after it, they need a new, appended
migration. Either way, update this document.

## Storage

- Single SQLite file `banqeer.db` in the OS application-data directory
  (resolved by Tauri's path API).
- Accessed only from Rust via SQLx, with runtime-checked queries
  (`sqlx::query_as`), covered by tests against an in-memory database that runs
  the real migrations.
- Pragmas on every connection: `journal_mode = WAL`, `foreign_keys = ON`,
  `busy_timeout = 5000`.
- Migrations embedded with `sqlx::migrate!()` and run at startup. Until the
  first release there is one migration, edited in place, and a local
  database is reset with `pnpm db:fresh` (ADR-0015); after it, append-only.
- Timestamps: ISO-8601 UTC text (`2026-11-27T16:38:21.123Z`).
- IDs: UUID v7 as text, generated in Rust. Time-ordered, so history and
  recently created items sort naturally.
- Booleans: `INTEGER` 0/1.
- Structured request parts (params, headers, body, auth) are JSON text. Their
  shapes are the IPC types in `ipc-contracts.md`, validated by serde on read.
  No per-value `schema_version`: if a JSON shape changes, a migration rewrites
  the stored values and serde defaults handle added optional fields.
- **Secrets are stored in plaintext** (ADR-0008). This is a deliberate MVP
  choice; see "Credential store path" below.

## Entities

```
collections 1──* folders (self-nesting via parent_folder_id)
collections 1──* requests (optionally inside a folder)
environment_groups 1──* environment_group_variables
environment_groups 1──* environments (optional, ADR-0014)
environments 1──* environment_variables
history_entries (independent snapshot, optional links to request/environment)
tab_session (open tabs and their unsaved drafts)
app_settings (key/value)
```

## Tables

### collections
| Column | Type | Notes |
| --- | --- | --- |
| id | TEXT PK | |
| name | TEXT NOT NULL | |
| description | TEXT | |
| sort_order | INTEGER NOT NULL | |
| created_at | TEXT NOT NULL | |
| updated_at | TEXT NOT NULL | |

### folders
| Column | Type | Notes |
| --- | --- | --- |
| id | TEXT PK | |
| collection_id | TEXT NOT NULL FK → collections.id | ON DELETE CASCADE |
| parent_folder_id | TEXT FK → folders.id | NULL = top level; ON DELETE CASCADE |
| name | TEXT NOT NULL | |
| description | TEXT | Markdown, NULL when empty (migration `0002`, ADR-0020) |
| sort_order | INTEGER NOT NULL | |
| created_at / updated_at | TEXT NOT NULL | |

Index: `(collection_id, parent_folder_id, sort_order)`.

Moving a folder checks in Rust that the target is not the folder itself or one
of its descendants, and that the target is in the same collection as all moved
children (children's `collection_id` is updated in the same transaction when
moving across collections).

### requests
| Column | Type | Notes |
| --- | --- | --- |
| id | TEXT PK | |
| collection_id | TEXT NOT NULL FK → collections.id | ON DELETE CASCADE |
| folder_id | TEXT FK → folders.id | NULL = collection root; ON DELETE CASCADE |
| name | TEXT NOT NULL | |
| method | TEXT NOT NULL | CHECK in (GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS) |
| url | TEXT NOT NULL | URL without query string, may contain `{{variables}}` |
| params_json | TEXT NOT NULL | `KeyValue[]` (query parameters, source of truth) |
| headers_json | TEXT NOT NULL | `KeyValue[]` |
| body_json | TEXT NOT NULL | `RequestBody` tagged union |
| auth_json | TEXT NOT NULL | `Auth` tagged union (plaintext secrets, ADR-0008) |
| description | TEXT | Markdown, NULL when empty (migration `0002`, ADR-0020) |
| sort_order | INTEGER NOT NULL | |
| created_at / updated_at | TEXT NOT NULL | |

Index: `(collection_id, folder_id, sort_order)`.

`sort_order`: siblings are renumbered (0, 1, 2, …) in one transaction on move
or reorder. Collections are small enough that this is cheap and simple.

### request_examples
Added by migration `0002` (ADR-0020), used by task 0037. Duplicating a
request copies its examples.

| Column | Type | Notes |
| --- | --- | --- |
| id | TEXT PK | |
| request_id | TEXT NOT NULL FK → requests.id | ON DELETE CASCADE |
| name | TEXT NOT NULL | e.g. "200 OK" |
| status_code | INTEGER NOT NULL | |
| status_text | TEXT | |
| headers_json | TEXT NOT NULL | response headers |
| content_type | TEXT | |
| body | TEXT NOT NULL | ≤ 1 MiB |
| sort_order | INTEGER NOT NULL | |
| created_at / updated_at | TEXT NOT NULL | |

Index: `(request_id, sort_order)`.

### environment_groups
ADR-0014.

| Column | Type | Notes |
| --- | --- | --- |
| id | TEXT PK | |
| name | TEXT NOT NULL UNIQUE | |
| sort_order | INTEGER NOT NULL | |
| created_at / updated_at | TEXT NOT NULL | |

### environment_group_variables
Same columns as `environment_variables`, with `group_id TEXT NOT NULL FK →
environment_groups.id` (ON DELETE CASCADE) and `UNIQUE(group_id, key)`.
`environment_group_save` replaces a group's variable set in one transaction.

### environments
| Column | Type | Notes |
| --- | --- | --- |
| id | TEXT PK | |
| group_id | TEXT FK → environment_groups.id | NULL = ungrouped; ON DELETE CASCADE |
| name | TEXT NOT NULL | Unique per group (index below) |
| is_active | INTEGER NOT NULL DEFAULT 0 | |
| sort_order | INTEGER NOT NULL | Within the group |
| created_at / updated_at | TEXT NOT NULL | |

Indexes:
`CREATE UNIQUE INDEX environments_group_name ON environments (COALESCE(group_id, ''), name);`
`CREATE INDEX environments_group_idx ON environments (group_id, sort_order);`
Partial unique index enforces at most one active environment:
`CREATE UNIQUE INDEX environments_one_active ON environments(is_active) WHERE is_active = 1;`
`environment_set_active` clears and sets in one transaction.

Resolution (`db::environments::load_variables`): the group's enabled
variables, then the environment's enabled variables on top.

### environment_variables
| Column | Type | Notes |
| --- | --- | --- |
| id | TEXT PK | |
| environment_id | TEXT NOT NULL FK → environments.id | ON DELETE CASCADE |
| key | TEXT NOT NULL | UNIQUE(environment_id, key) |
| value | TEXT NOT NULL | Plaintext, including secrets (ADR-0008) |
| is_secret | INTEGER NOT NULL DEFAULT 0 | Masked in UI, never logged |
| enabled | INTEGER NOT NULL DEFAULT 1 | |
| sort_order | INTEGER NOT NULL | |

`environment_save` replaces the environment's variable set in one transaction.

### history_entries
| Column | Type | Notes |
| --- | --- | --- |
| id | TEXT PK | UUID v7, so ordering by id = ordering by time |
| request_id | TEXT FK → requests.id | ON DELETE SET NULL |
| environment_id | TEXT FK → environments.id | ON DELETE SET NULL |
| request_snapshot_json | TEXT NOT NULL | Unresolved `RequestDraft` as sent from the editor |
| method | TEXT NOT NULL | For the list view |
| url | TEXT NOT NULL | Unresolved URL, for the list view |
| status_code | INTEGER | NULL on failure |
| status_text | TEXT | |
| duration_ms | INTEGER | |
| response_size_bytes | INTEGER | Full decoded size |
| response_headers_json | TEXT | Ordered `[{key, value}]` |
| response_content_type | TEXT | |
| response_body | TEXT | Text bodies only, first 1 MB; NULL for binary |
| response_body_truncated | INTEGER NOT NULL DEFAULT 0 | |
| error_code | TEXT | `AppError.code` when failed |
| error_message | TEXT | Safe message when failed |
| created_at | TEXT NOT NULL | |

Indexes: `(created_at DESC)`, `(request_id)`.

Rules:
- Resolved URL, resolved headers, and resolved bodies are **not** stored.
- Cancelled executions are not stored.
- Retention: the newest 500 entries are kept. The insert and the pruning
  `DELETE` run in the same transaction.

### tab_session
| Column | Type | Notes |
| --- | --- | --- |
| id | TEXT PK | Tab id |
| request_id | TEXT FK → requests.id | NULL for unsaved scratch tabs; ON DELETE SET NULL |
| title | TEXT NOT NULL | Shown for scratch tabs and when the request is deleted |
| draft_json | TEXT | Unsaved `RequestDraft`, NULL if clean |
| position | INTEGER NOT NULL | |
| is_active | INTEGER NOT NULL DEFAULT 0 | |

`tabs_save` replaces all rows in one transaction. Responses are not persisted
with tabs.

### app_settings
| Column | Type | Notes |
| --- | --- | --- |
| key | TEXT PK | |
| value_json | TEXT NOT NULL | |

MVP keys:

| Key | Type | Default |
| --- | --- | --- |
| `http.timeoutMs` | integer, `0` = no limit | `0` |
| `http.followRedirects` | boolean | `true` |
| `http.verifyTls` | boolean | `true` |
| `ui.theme` | `"light"`, `"dark"`, or `"system"` (ADR-0013, task 0015) | `"system"` |
| `ui.editor.fontSize` | 11, 12, 13, 14, or 16 (ADR-0016) | `12` |
| `ui.editor.tabSize` | 2 or 4 | `2` |
| `ui.editor.wordWrap` | boolean | `false` |
| `ui.editor.autoPretty` | boolean | `true` |
| `ui.editor.autoCloseBrackets` | boolean | `true` |
| `history.limit` | 0, 100, 500, or 1000; 0 = no history (ADR-0016) | `500` |

Missing keys fall back to defaults in Rust; defaults are not seeded.

## Credential store path (Version 2)

The MVP keeps secret values in `environment_variables.value` and inside
`requests.auth_json`. To move them to the OS credential store later without
reshaping the schema now:

- All reads and writes of these values already go through `db::environments`
  and `db::collections` in Rust; the frontend never reads SQLite.
- A future migration can store a placeholder (or an added nullable
  `secret_ref` column) for rows with `is_secret = 1`, and the db module would
  fetch the real value from the credential store. No IPC shape changes.
- Auth fields are expected to use `{{variables}}` for real tokens; the UI
  suggests this, which keeps most secrets in the `is_secret` path.
