# IPC Contracts

Status: **Accepted** (ADR-0005). Once implementation starts, this document is
the source of truth for the boundary between the webview and the Rust core;
any change to a command must update it in the same change.

## Conventions

- Transport: Tauri 2 commands (`invoke`). No events are needed in the MVP
  (send/cancel is request/response; there is no streaming progress).
- Command names: `snake_case`, prefixed by domain (`http_`, `response_`,
  `collection_`, ...).
- Payload fields: `camelCase` in JSON (`#[serde(rename_all = "camelCase")]`).
  Tagged unions use `#[serde(tag = "type")]` (or `"kind"` where noted).
- Every command returns `Result<T, AppError>`.
- Types are hand-written twice: serde structs in `src-tauri/src/models/` and Zod
  schemas in `src/lib/ipc/schemas/` (TS types are `z.infer` of the schemas).
  No code generation.
- The frontend validates **every** success value and error with Zod in
  `lib/ipc/client.ts`. Rust validates every input (serde shape + explicit
  checks) and returns `validation` errors.
- Only `src/lib/ipc/` calls `invoke`.
- Error messages never contain header values, bodies, or variable values.

### Contract tests

Drift between the two hand-written copies is caught by fixtures:

1. A Rust test builds representative values of each IPC type (every union
   variant, every error code) and writes them as JSON to `fixtures/ipc/*.json`.
2. A Vitest test parses each fixture with the matching Zod schema and fails on
   any mismatch.
3. Fixtures are committed. A Rust change that alters JSON output changes the
   fixtures in the diff, which makes contract changes visible in review.

## Error shape

```ts
type AppError = {
  code:
    | "validation"      // input rejected by Rust (details.field)
    | "not_found"
    | "conflict"        // e.g. duplicate environment name
    | "database"
    | "network"         // details.kind, see below
    | "cancelled"
    | "io"              // body file read, save, reveal, import/export files
    | "parse"           // cURL or collection import parse failure
    | "internal";
  message: string;      // human readable, safe to display
  details?: Record<string, unknown>;
};

// For code === "network":
// details.kind: "dns" | "connect" | "tls" | "timeout"
//             | "tooManyRedirects" | "bodyTooLarge" | "other"
```

HTTP 4xx and 5xx are successful `HttpResponse` values, not errors.

## Shared types

```ts
type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

type KeyValue = { key: string; value: string; enabled: boolean };

type RequestBody =
  | { type: "none" }
  | { type: "json"; text: string }
  | { type: "raw"; text: string; contentType: string }
  | { type: "formUrlEncoded"; fields: KeyValue[] }
  | { type: "multipart"; parts: MultipartPart[] }
  | { type: "binary"; filePath: string | null };

type MultipartPart =                         // tagged by "kind"
  | { kind: "text"; key: string; value: string; enabled: boolean }
  | { kind: "file"; key: string; filePath: string; enabled: boolean };

type Auth =
  | { type: "none" }
  | { type: "basic"; username: string; password: string }
  | { type: "bearer"; token: string }
  | { type: "apiKey"; key: string; value: string; in: "header" | "query" };

type RequestDraft = {
  method: HttpMethod;
  url: string;          // without query string; may contain {{variables}}
  params: KeyValue[];   // query parameters, source of truth
  headers: KeyValue[];
  body: RequestBody;
  auth: Auth;
  description?: string; // markdown, ≤ 64 KiB, never sent (ADR-0020); absent when empty
};

type ResponseBody =
  | { kind: "text"; text: string; truncated: boolean }   // preview ≤ 2 MB
  | { kind: "binary" };                                   // no inline data

type HttpResponse = {
  executionId: string;
  status: number;
  statusText: string;
  headers: { key: string; value: string }[];   // ordered, duplicates kept
  contentType: string | null;
  body: ResponseBody;
  sizeBytes: number;                           // full decoded body size
  durationMs: number;
  unresolvedVariables: string[];               // names left as {{name}}
  tlsVerificationDisabled: boolean;
  historyEntryId: string | null;               // null if the history write failed
};

type HttpSettings = {
  timeoutMs: number;          // 0 = no limit
  followRedirects: boolean;
  verifyTls: boolean;
};
```

Request draft types (`HttpMethod`, `KeyValue`, `RequestBody`,
`MultipartPart`, `Auth`, `RequestDraft`) were added in task 0004. Rust:
`src-tauri/src/models/request.rs` (`Auth::ApiKey` names the field `location`
and serializes it as `in`; the `none` variants are empty struct variants so
unknown fields are rejected). Frontend: `src/lib/ipc/schemas/request.ts`
(with `createEmptyDraft()`). Fixture: `fixtures/ipc/request_draft.json`
(first entry is the empty draft; covers every method, body, part kind and
auth variant).

Entity types:

```ts
type Collection = { id: string; name: string; description: string | null;
                    sortOrder: number; createdAt: string; updatedAt: string };
type Folder = { id: string; collectionId: string; parentFolderId: string | null;
                name: string; description: string | null; // markdown (ADR-0020)
                sortOrder: number; createdAt: string; updatedAt: string };
type SavedRequest = { id: string; collectionId: string; folderId: string | null;
                      name: string; sortOrder: number; draft: RequestDraft;
                      createdAt: string; updatedAt: string };

type RequestSummary = { id: string; name: string; method: HttpMethod; sortOrder: number };
type FolderNode = Folder & { folders: FolderNode[]; requests: RequestSummary[] };
type CollectionTree = Collection & { folders: FolderNode[]; requests: RequestSummary[] };

type EnvironmentVariable = { id: string | null;   // null when new
                             key: string; value: string; isSecret: boolean;
                             enabled: boolean };
type Environment = { id: string | null; groupId: string | null; name: string;
                     isActive: boolean; variables: EnvironmentVariable[] };
type EnvironmentGroup = { id: string | null; name: string;      // ADR-0014
                          variables: EnvironmentVariable[] };

type HistoryEntrySummary = { id: string; method: HttpMethod; url: string;
                             statusCode: number | null; durationMs: number | null;
                             errorCode: string | null; createdAt: string };
type HistoryEntry = HistoryEntrySummary & {
  requestId: string | null; environmentId: string | null;
  request: RequestDraft;
  statusText: string | null; sizeBytes: number | null;
  responseHeaders: { key: string; value: string }[] | null;
  contentType: string | null;
  responseBody: string | null; responseBodyTruncated: boolean;
  errorMessage: string | null;
};

type TabState = { id: string; requestId: string | null; title: string;
                  draft: RequestDraft | null; position: number; isActive: boolean };
```

## Commands

### App
| Command | Input | Output |
| --- | --- | --- |
| `app_info` | none | `AppInfo` |
| `app_open_link` | `{ link: AppLink }` | `void` |
| `update_check` | none | `UpdateInfo` |
| `update_settings_get` | none | `UpdateSettings` |
| `update_settings_update` | `{ settings: UpdateSettings }` | `UpdateSettings` |

```ts
type AppInfo = { name: string; version: string };   // product name and version
```

Added in task 0001 to prove the IPC pipeline end to end. Values come from the
Tauri package info (`productName` and `version` in `tauri.conf.json`). Never
fails in practice; any error is an `AppError` like every other command.
Rust: `src-tauri/src/commands/app.rs`, `models/app.rs`. Frontend:
`src/lib/ipc/commands/app.ts`, `schemas/app.ts`. Fixture:
`fixtures/ipc/app_info.json`.

```ts
type AppLink = "repository" | "issues" | "license" | "releases";
type UpdateInfo = { currentVersion: string; latestVersion: string; available: boolean };
type UpdateSettings = { autoCheck: boolean | null;          // null = not asked yet
                        lastCheckedAt: string | null;
                        lastNotifiedVersion: string | null };
```

`app_open_link` (task 0028) opens a fixed project page (the GitHub
repository, its issues, or the license file) in the default browser from
Rust. The webview names a page, never a URL, so it cannot open other
addresses; a failure is an `io` error.

`update_check` (ADR-0022, task 0041) asks GitHub's latest-release API from
Rust and compares versions numerically; unreachable or refused → `network`,
an unreadable answer or tag → `parse`. `releases` opens the latest release
page. Update settings are shared (stored in `banqeer.db`).

### Workspaces
Local workspaces (ADR-0021, task 0040). Every command returns the whole list.

| Command | Input | Output |
| --- | --- | --- |
| `workspace_list` | none | `WorkspaceList` |
| `workspace_create` | `{ name }` | `WorkspaceList` |
| `workspace_rename` | `{ id, name }` | `WorkspaceList` |
| `workspace_delete` | `{ id }` | `WorkspaceList` |
| `workspace_switch` | `{ id }` | `WorkspaceList` |

```ts
type Workspace = { id: string; name: string; isDefault: boolean; createdAt: string };
type WorkspaceList = { activeId: string; workspaces: Workspace[] };
```

Names are trimmed, required, at most 64 characters, and unique ignoring case
(`validation`, field `name`). `workspace_create` makes the new workspace
active. `workspace_delete` refuses Default (`validation`, field `id`) and
switches to Default first when the active one is deleted; its file is
deleted. `workspace_switch` cancels running requests, opens (and migrates)
the workspace's database, and remembers it. Unknown id → `not_found`. Every
other data command acts on the active workspace; settings commands always
use `banqeer.db` (shared). Rust: `state.rs`, `workspaces.rs`,
`commands/workspaces.rs`, `models/workspace.rs`; frontend:
`lib/ipc/commands/workspaces.ts`, `schemas/workspace.ts`.

### Examples
Saved example responses of a request (ADR-0020, task 0037).

| Command | Input | Output |
| --- | --- | --- |
| `example_list` | `{ requestId }` | `RequestExample[]` |
| `example_create` | `{ input: ExampleInput }` | `RequestExample` |
| `example_rename` | `{ id, name }` | `RequestExample` |
| `example_delete` | `{ id }` | `void` |

```ts
type RequestExample = { id: string; requestId: string; name: string;
                        statusCode: number; statusText: string | null;
                        headers: ResponseHeader[]; contentType: string | null;
                        body: string;            // ≤ 1 MiB text
                        sortOrder: number; createdAt: string; updatedAt: string };
type ExampleInput = Omit<RequestExample, "id" | "sortOrder" | "createdAt" | "updatedAt">;
```

`example_create` places the example last; an unknown request → `not_found`,
a blank name → `validation` (`name`), a body over 1 MiB → `validation`
(`body`). An unknown request lists no examples. Deleting a request deletes
its examples; duplicating a request, folder, or collection copies them.
Rename / delete of an unknown example → `not_found`. Rust:
`commands/examples.rs`, `db/examples.rs`, `models/example.rs`; frontend:
`lib/ipc/commands/examples.ts`, `schemas/example.ts`.

### HTTP
| Command | Input | Output |
| --- | --- | --- |
| `http_execute` | `{ executionId, request: RequestDraft, environmentId: string \| null, requestId: string \| null }` | `HttpResponse` |
| `http_cancel` | `{ executionId }` | `void` (no-op if unknown or finished) |

The frontend generates `executionId` (UUID v4) so it can cancel before the
response returns. Cancelling makes `http_execute` reject with `cancelled`.

Added in task 0006. Notes:

- `executionId` must be a UUID (`validation`, `field = "executionId"`); an
  id already in flight is rejected the same way. Ids are compared in their
  lower-case hyphenated form.
- Errors before sending: `not_found` (unknown `environmentId`),
  `validation` with `field` = `url` (must start with `http://` or
  `https://`), `headers.<index>.key` / `.value`, `auth.key` / `auth.value`
  / `auth.token` / `auth.password`, `body.contentType`, `body.filePath`;
  `io` with `field` = `body.filePath` or `body.parts.<index>.filePath`
  (file missing or unreadable).
- Errors while sending: `network` with `details.kind`, `cancelled`, `io`
  (temporary file write).
- `historyEntryId` is the entry written by task 0007's history insert;
  `null` only when that write failed.

Rust: `src-tauri/src/models/http.rs`, `http/` (`build.rs`, `auth.rs`,
`executions.rs`, `response.rs`, `body_store.rs`, `mod.rs`),
`commands/http.rs`. Frontend: `src/lib/ipc/schemas/http.ts`,
`src/lib/ipc/commands/http.ts` (`newExecutionId`, `executeRequest`,
`cancelRequest`). Fixture: `fixtures/ipc/http_response.json`.

Used by the tab store since task 0010 (`src/features/tabs/store.ts`,
`send` / `cancel`): one execution per tab, a new send cancels the running
one, and a result is applied only while its `executionId` is still the
tab's current one. The send state lives in `executions` next to the tabs
and is never persisted.

### Response files
| Command | Input | Output |
| --- | --- | --- |
| `response_save_body` | `{ executionId, filePath }` | `{ savedPath: string; bytesWritten: number }` |
| `response_reveal_saved_file` | `{ executionId }` | `void` |

Behavior:

- `response_save_body`
  - `filePath` comes from the native save dialog (`tauri-plugin-dialog`,
    called by the frontend).
  - Copies the **full** body from the execution's temporary file (disk-backed
    body store, ADR-0006) to `filePath` with a streaming copy, not the
    preview.
  - Records `savedPath` for that `executionId` (a later save replaces it).
  - Errors: `not_found` (temporary file already cleaned up or unknown
    execution; the UI asks the user to send again), `io` (copy failed).
- `response_reveal_saved_file`
  - Takes no path: Rust uses the path it recorded for that execution, so the
    webview cannot ask the OS to reveal arbitrary files.
  - Checks the file exists, then calls
    `tauri_plugin_opener::reveal_item_in_dir(path)`: Finder (macOS) and
    Explorer (Windows) open the folder with the file selected; on Linux the
    file manager is asked over the freedesktop `FileManager1` D-Bus interface,
    falling back to opening the parent folder.
  - Errors: `not_found` (nothing saved for this execution, or the file no
    longer exists; the UI hides the action), `io` (the OS call failed).
- UI rule: "Show in Folder / Klasörde Göster" appears only after
  `response_save_body` succeeded for the response currently shown. The saved
  path is kept in the tab store next to the response and cleared when a new
  response replaces it. Saved-path records do not survive restarts.

Added in task 0011. Arguments: `response_save_body { executionId, filePath }`,
`response_reveal_saved_file { executionId }`. Notes:

- `executionId` must be a UUID (`validation`, `field = "executionId"`).
- `filePath` must be absolute and outside the temporary responses directory
  (`validation`, `field = "filePath"`). The copy is written to
  `<filePath>.banqeer-part` and renamed over `filePath`, so a failed copy
  (`io`) leaves nothing at the chosen path. The copy runs on a blocking
  thread.
- `not_found` from `response_save_body` means the temporary body is gone
  (unknown, failed, or evicted by the 50 files / 1 GB budget); saved copies
  and their records are never touched by that cleanup.
- Rust: `src-tauri/src/models/response.rs` (`SavedBody`),
  `http/body_store.rs` (`save_body`, `saved_file`), `commands/response.rs`.
  Frontend: `src/lib/ipc/schemas/response.ts`,
  `src/lib/ipc/commands/response.ts`, tab store actions `saveResponseBody`
  (opens the save dialog with `suggestedFileName`) and
  `revealSavedResponse`; the tab's `savedPath` lives in its execution
  state. Fixture: `fixtures/ipc/saved_body.json`.

### Collections, folders, requests
| Command | Input | Output |
| --- | --- | --- |
| `collection_list` | none | `CollectionTree[]` |
| `collection_create` | `{ name, description? }` | `Collection` |
| `collection_update` | `{ id, name, description? }` | `Collection` |
| `collection_delete` | `{ id }` | `void` |
| `folder_create` | `{ collectionId, parentFolderId?, name }` | `Folder` |
| `folder_update` | `{ id, name }` | `Folder` |
| `folder_set_description` | `{ id, description: string \| null }` | `Folder` |
| `folder_delete` | `{ id }` | `void` |
| `request_get` | `{ id }` | `SavedRequest` |
| `request_save` | `{ id?, collectionId, folderId?, name, draft: RequestDraft }` | `SavedRequest` |
| `request_delete` | `{ id }` | `void` |
| `request_duplicate` | `{ id }` | `SavedRequest` |
| `folder_duplicate` | `{ id }` | `FolderNode` (deep copy, placed after the original) |
| `collection_duplicate` | `{ id }` | `CollectionTree` (deep copy) |
| `item_move` | `{ kind: "folder" \| "request", id, targetCollectionId, targetFolderId?, index }` | `void` |

Duplicates get new ids and a name suffix (" Copy"). Deep copies run in one
transaction.

Added in task 0008. Arguments: `request_save { input }` and
`item_move { input }` take the object from the table wrapped in `input`
(so unknown fields are rejected, as with `http_execute`); the other
commands take their fields as top-level arguments. Optional fields may be
`null` or missing. Behavior:

- Names are stored trimmed; an empty name is `validation` with
  `field = "name"`. Siblings may share a name. An empty `description` is
  stored as `null`.
- Within one parent, folders and requests are two separate lists, each
  ordered by `sortOrder`. New items go last in their list; duplicates go
  right after the original. Only the top copied item gets " Copy".
- `item_move`: `index` is a position in the target list of the moved kind
  (a larger index places the item last); both affected lists are
  renumbered 0, 1, 2, …. A folder moved to another collection takes its
  whole subtree with it. Errors: `not_found` (item or target collection),
  `validation` with `field = "targetFolderId"` (target folder not in the
  target collection, or a folder moved into itself or a descendant).
- `request_save` with an `id` updates name and draft only; a
  `collectionId` / `folderId` different from the stored one is
  `validation` (moving is `item_move`). Without an `id`, an unknown
  collection is `not_found` and a folder from another collection is
  `validation` with `field = "folderId"`. `folder_create` reports the same
  as `field = "parentFolderId"`.
- Deletes cascade to the contents; history entries keep existing with
  `requestId: null`. A saved draft that cannot be read is a `database`
  error.

Rust: `src-tauri/src/models/collection.rs`, `db/collections.rs`,
`commands/collections.rs`. Frontend: `src/lib/ipc/schemas/collection.ts`,
`src/lib/ipc/commands/collections.ts`, `src/features/collections/store.ts`.
Fixtures: `fixtures/ipc/collection_tree.json`,
`fixtures/ipc/saved_request.json`.

### Environments
| Command | Input | Output |
| --- | --- | --- |
| `environment_list` | none | `Environment[]` (with variables) |
| `environment_save` | `Environment` | `Environment` |
| `environment_delete` | `{ id }` | `void` |
| `environment_set_active` | `{ id: string \| null }` | `void` |
| `environment_group_list` | none | `EnvironmentGroup[]` (with variables) |
| `environment_group_save` | `{ group: EnvironmentGroup }` | `EnvironmentGroup` |
| `environment_group_delete` | `{ id }` | `void` |

Added in task 0005. Arguments: `environment_save { environment }`,
`environment_delete { id }`, `environment_set_active { id }` (`id` may be
`null` to clear). Behavior:

- `environment_save`: `id: null` creates (placed last, inactive), otherwise
  updates; the variable set is replaced in one transaction, existing variable
  ids are kept and `null` ids get new ones. The input `isActive` is ignored.
  Names are stored trimmed. Errors: `validation` with `details.field` =
  `name`, `variables.<index>.key` (empty, not `[A-Za-z0-9_.-]+`, or
  duplicate), or `variables.<index>.id` (duplicate, or not a variable of this
  environment); `conflict` with `field = "name"` (case-sensitive duplicate);
  `not_found` (unknown `id`).
- `environment_delete`, `environment_set_active`: `not_found` for an unknown
  id; a failed `set_active` changes nothing.
- Outputs always carry ids (the frontend parses them with
  `StoredEnvironmentSchema`).
- Groups (task 0020, ADR-0014): `environment_save` with an unknown
  `groupId` → `not_found` (`field = "groupId"`); a new environment, or one
  whose `groupId` changes, is placed last in its group; names are unique per
  group (`conflict`, `field = "name"`). `environment_group_save` validates
  like `environment_save` (`name`, `variables.<index>.key|id`), `conflict`
  on a duplicate group name, `not_found` for an unknown id; new groups are
  placed last. `environment_group_delete` deletes the group, its
  environments, and their variables (`not_found` for an unknown id).
  `http_execute` / `curl_export` resolve with the group's enabled variables
  and the environment's enabled variables on top.

Rust: `src-tauri/src/models/environment.rs`, `db/environments.rs`
(`load_variables` feeds `http_execute`), `commands/environments.rs`.
Frontend: `src/lib/ipc/schemas/environment.ts`,
`src/lib/ipc/commands/environments.ts`, `src/features/environments/store.ts`.
Fixtures: `fixtures/ipc/environment.json`, `fixtures/ipc/environment_group.json`.

### History
| Command | Input | Output |
| --- | --- | --- |
| `history_list` | `{ limit, before? }` (`before` = entry id, cursor paging) | `HistoryEntrySummary[]` |
| `history_get` | `{ id }` | `HistoryEntry` |
| `history_delete` | `{ id }` | `void` |
| `history_clear` | none | `void` |

Replay is a frontend action: load the snapshot via `history_get` into a tab and
call `http_execute` with the currently active environment.

Added in task 0007. Notes:

- Recorded by `http_execute`: every execution that reached the send step
  (any HTTP status, or a `network` / `io` failure while sending or reading).
  Not recorded: `cancelled`, and failures before sending (validation,
  unknown environment, unreadable body files).
- `request` is the draft before variable resolution. `requestId` /
  `environmentId` are `null` when the request or environment no longer
  exists. `responseBody` holds at most 1 MiB of decoded text (`null` for
  binary bodies and failures). The newest 500 entries are kept.
- `history_list { limit, before }`: newest first; `limit` 1–200
  (`validation`, `field = "limit"`); `before` = id of the last entry of the
  previous page. `history_get` / `history_delete`: `not_found` for an
  unknown id; a stored entry that cannot be read → `database`.

Rust: `src-tauri/src/models/history.rs`, `db/history.rs`,
`commands/history.rs`; the insert is called from `http/mod.rs`. Frontend:
`src/lib/ipc/schemas/history.ts`, `src/lib/ipc/commands/history.ts`,
`src/features/history/store.ts`. Fixtures: `fixtures/ipc/history_summary.json`,
`fixtures/ipc/history_entry.json`.

### Tabs session
| Command | Input | Output |
| --- | --- | --- |
| `tabs_load` | none | `TabState[]` |
| `tabs_save` | `TabState[]` | `void` |

Added in task 0009. `tabs_save` takes the session under the argument name
`tabs` and replaces all rows in one transaction; the array order is the
position (the input `position` is ignored). An unknown `requestId` is stored
as `null`. Errors: `validation` with `details.field` = `tabs` (more than 100
tabs, or more than one active), `tabs.<index>.id` (empty or duplicate), or
`tabs.<index>.title` (empty). `tabs_load` returns the tabs by position; a
stored draft that cannot be read comes back as `draft: null` (logged without
values) and only the first active row stays active.

The frontend sends `draft: null` for a clean linked tab and the current
draft for scratch and dirty tabs; a clean linked tab is restored from
`request_get`. Rust: `src-tauri/src/models/tab.rs`, `db/tabs.rs`,
`commands/tabs.rs`. Frontend: `src/lib/ipc/schemas/tab.ts`,
`src/lib/ipc/commands/tabs.ts`, `src/features/tabs/store.ts`. Fixture:
`fixtures/ipc/tab_state.json`.

### Settings
| Command | Input | Output |
| --- | --- | --- |
| `settings_get` | none | `HttpSettings` |
| `settings_update` | `HttpSettings` | `HttpSettings` |
| `ui_settings_get` | none | `UiSettings` |
| `ui_settings_update` | `UiSettings` | `UiSettings` |
| `data_settings_get` | none | `DataSettings` |
| `data_settings_update` | `{ settings: DataSettings }` | `DataSettings` |
| `data_location` | none | `{ dataDir: string }` |
| `data_reveal` | none | `void` |
| `data_reset` | none | `void` |

Changing `followRedirects` or `verifyTls` rebuilds the shared HTTP client.
Executions already in flight finish with the old client.

Implemented in task 0003. `settings_update` takes its input under the
argument name `settings` (`invoke("settings_update", { settings })`) and
returns the stored value. Rust rejects unknown fields and a `timeoutMs` above
`Number.MAX_SAFE_INTEGER` (`validation`, `details.field = "timeoutMs"`).
Order: validate, build the new client if needed, persist, then swap; a failed
write leaves the in-memory settings unchanged. Rust:
`src-tauri/src/commands/settings.rs`, `models/settings.rs`, `db/settings.rs`,
`http/client.rs`, `state.rs`. Frontend: `src/lib/ipc/commands/settings.ts`,
`schemas/settings.ts`, `src/features/settings/store.ts`. Fixture:
`fixtures/ipc/http_settings.json`.

Interface settings (ADR-0013, task 0015): `UiSettings { theme: "light" |
"dark" | "system" }`, strict. `ui_settings_update` takes it under the
argument name `settings`, stores `ui.theme`, then sets the main window theme
from Rust (`system` → follow the OS); a window failure is logged, not
returned. `ui_settings_get` reads the database (missing or unreadable →
`system`). Rust: `models/settings.rs`, `db/settings.rs`,
`commands/settings.rs`; the window theme is also set at startup in `lib.rs`.
Frontend: `src/lib/ipc/commands/settings.ts`, `schemas/settings.ts`,
`src/features/settings/ui-store.ts`, `src/app/theme.ts`. Fixture:
`fixtures/ipc/ui_settings.json`.

Editor and data settings (ADR-0016, task 0024): `UiSettings` gains
`editor: EditorSettings { fontSize: 11 | 12 | 13 | 14 | 16; tabSize: 2 | 4;
wordWrap; autoPretty; autoCloseBrackets }` (keys `ui.editor.*`; an
unsupported value → `validation` with `details.field = "editor.fontSize"`
/ `"editor.tabSize"`; stored values that are missing or unsupported read
as defaults). `DataSettings { historyLimit: 0 | 100 | 500 | 1000 }` (key
`history.limit`, default 500; 0 = `http_execute` records nothing and
returns `historyEntryId: null`); `data_settings_update` prunes to a lower
limit at once. `data_location` returns the app data directory;
`data_reveal` shows `banqeer.db` in the file manager from Rust (no opener
permission for the webview); `data_reset` deletes collections (folders,
requests), environment groups, environments, history, and the tab session
in one transaction, keeping `app_settings`. Rust: `models/settings.rs`,
`db/settings.rs`, `db/history.rs`, `db/data.rs`, `commands/data.rs`.
Frontend: `src/lib/ipc/commands/data.ts`, `schemas/settings.ts`,
`src/features/settings/data-store.ts`. Fixtures: `ui_settings.json`,
`data_settings.json`.

### Import and export
| Command | Input | Output |
| --- | --- | --- |
| `curl_import` | `{ command: string }` | `{ draft: RequestDraft; warnings: string[] }` |
| `curl_export` | `{ request: RequestDraft, environmentId: string \| null, resolveVariables: boolean }` | `string` |
| `collection_export` | `{ collectionId, filePath }` | `void` |
| `collection_import` | `{ filePath }` | `CollectionTree` |
| `postman_export` | `{ collectionId, filePath }` | `void` |
| `postman_import` | `{ filePath }` | `PostmanImport` |
| `openapi_export` | `{ collectionId, filePath }` | `OpenApiExport` |
| `openapi_import` | `{ filePath }` | `OpenApiImport` |

File paths come from the native file dialog. Collection files use the banqeer
JSON format v2 (ADR-0010, ADR-0020): v1 plus optional `description` on
folders and requests (in the draft) and optional `examples` (name,
statusCode, statusText, headers, contentType, body) on requests; empty ones
are left out, and version 1 files still import. Postman and OpenAPI
import / export carry descriptions and examples too (task 0038). `warnings` lists ignored or unsupported cURL flags.

cURL notes (task 0012):

- `curl_import` argument `command`. A command that is not a cURL command
  (empty, bad quoting, first word not `curl`, unsupported `-X` method) →
  `parse`; over 1 MiB → `validation` (`field = "command"`). Warnings and
  messages name options only, never values from the command; repeated
  warnings are listed once. A single `Authorization: Bearer …` header is
  imported as Bearer auth, not as a header row.
- `curl_export` arguments `request`, `environmentId`, `resolveVariables`.
  With `resolveVariables: false` the draft is exported as written (`{{var}}`
  kept, environment not read). With `true` it is resolved with that
  environment's variables first; an unknown `environmentId` → `not_found`.
  The output is a single line with POSIX single-quote escaping; the query is
  encoded like Send.
- Rust: `models/curl.rs`, `codecs/curl.rs`, `commands/import_export.rs`.
  Frontend: `src/lib/ipc/commands/curl.ts`, `schemas/curl.ts`, tab store
  `openFromCurl` / `exportTabAsCurl`. Fixture: `fixtures/ipc/curl_import.json`.

Collection file notes (task 0013):

- File format v1: `{ "format": "banqeer.collection", "version": 1,
  "collection": { name, description, folders, requests } }`; a folder is
  `{ name, folders, requests }`, a request `{ name, request: RequestDraft }`.
  No ids, timestamps, or sort orders: array order is the order. Pretty JSON,
  UTF-8, trailing newline. Example: `fixtures/collections/example.banqeer.json`.
  Auth values and binary body file paths are written as stored.
- `collection_export` arguments `collectionId`, `filePath` (absolute, else
  `validation` with `field = "filePath"`). Unknown collection →
  `not_found`; written through `<filePath>.banqeer-part` and a rename;
  write failure → `io`.
- `collection_import` argument `filePath` (absolute). Over 50 MiB →
  `validation` (`field = "filePath"`); unreadable → `io`; not a collection,
  `version` 0 / missing, folders nested over 32 levels, or an item without a
  name → `parse`; `version` above 1 → `parse` ("made by a newer version").
  Always creates a new collection, placed last, with new ids, in one
  transaction.
- `postman_import` / `postman_export` (task 0033, ADR-0018): Postman
  Collection v2.1 (v2.0 read too). `PostmanImport = { collection:
  CollectionTree; warnings: string[] }`; `warnings` counts what was skipped
  ("2 scripts", "1 request with unsupported auth (oauth2)"), never quoting
  the file. Same path checks, 50 MiB limit, folder depth, and failures as
  the collection commands; a file that is not a Postman v2 collection →
  `parse`. Import creates a new collection like `collection_import`; export
  writes through `<filePath>.banqeer-part` and a rename. Rust:
  `codecs/postman.rs`, `models/postman.rs`; frontend:
  `lib/ipc/commands/postman.ts`, `schemas/postman.ts`.
- `openapi_import` / `openapi_export` (task 0034, ADR-0019): OpenAPI 3.0 /
  3.1, JSON or YAML, in; OpenAPI 3.0.3 out (`.json` file name → JSON,
  otherwise YAML). `OpenApiImport = { collection: CollectionTree;
  environment: StoredEnvironment | null; warnings: string[] }`: import
  also creates an ungrouped environment named after the API (`Name 2`, …
  if taken) with `baseUrl` = the first server; `environment` is `null`
  (with a warning) if that fails after the collection was stored.
  `OpenApiExport = { warnings: string[] }` (duplicate method and path).
  Swagger 2.0 or a non-OpenAPI file → `parse`. Export never writes secret
  values; `{{var}}` servers get the active environment's non-secret value
  as their default. Same path checks and 50 MiB limit as the collection
  commands. Rust: `codecs/openapi.rs`, `models/openapi.rs`; frontend:
  `lib/ipc/commands/openapi.ts`, `schemas/openapi.ts`.
- Rust: `codecs/collection.rs`, `db/collection_files.rs`,
  `commands/import_export.rs`. Frontend: `exportCollection` /
  `importCollection` in `src/lib/ipc/commands/collections.ts`, collections
  store actions of the same names (native file dialogs) and
  `collectionFileName`.

## Events (Rust → webview)

| Event | Payload | Sent when |
| --- | --- | --- |
| `menu://close-tab` | none | macOS menu "Close Tab" (Cmd+W) |

Added in task 0023. The macOS menu (`src-tauri/src/menu.rs`) binds Cmd+W to
"Close Tab" instead of the default "Close Window" (now Cmd+Shift+W); the
webview closes its active tab (`src/features/tabs/close-tab-shortcut.ts`).
Windows and Linux have no native menu: the webview handles Ctrl+W itself.
Listening needs only `core:default`.

## Tauri capabilities

The webview's `capabilities/default.json` grants only:

- `core:default`
- banqeer's own commands (listed above)
- `dialog:allow-open`, `dialog:allow-save`

`tauri-plugin-opener` is registered for Rust-side use only (revealing files,
opening the fixed project pages of `app_open_link`); no `opener:*` permission
is granted to the webview.
