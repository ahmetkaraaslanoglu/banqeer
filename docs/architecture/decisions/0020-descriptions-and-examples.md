# 0020. Descriptions and saved example responses

- Status: Accepted
- Date: 2026-12-20
- Related: ADR-0009 (migrations), ADR-0010 / 0018 / 0019 (file formats),
  ADR-0015 (`0001` frozen), ADR-0017 (docs publishing)

## Context

Documentation is the planned headline of banqeer's next versions
(ADR-0017). Its content starts in the desktop app: what a request does,
and what it returns. Today only collections have a description (stored,
not editable in the UI), and nothing can be documented on requests or
folders. Postman and OpenAPI imports skip descriptions and examples
because there is nowhere to put them (ADR-0018, ADR-0019). This is the
first schema change after a public release, so it must keep user data.

## Decision

### Data (migration `0002`, additive)

- `requests.description TEXT` and `folders.description TEXT` (nullable,
  `ALTER TABLE … ADD COLUMN`); `collections.description` already exists.
- New table `request_examples`: `id`, `request_id` (→ `requests`,
  `ON DELETE CASCADE`), `name`, `status_code`, `status_text`,
  `headers_json`, `content_type`, `body` (text, at most 1 MiB like
  history), `sort_order`, `created_at`, `updated_at`.
- No table rebuilds or data copies; v1.1 databases upgrade in place.

### Descriptions

- Markdown text, at most 64 KiB, `null` when empty.
- **Requests:** part of the draft (`RequestDraft.description`), so it is
  edited in the tab and saved with the request (Cmd/Ctrl+S), like every
  other field. It is never sent with the request.
- **Folders and collections:** edited in a dialog from the tree's "…"
  menu ("Edit description"), saved at once.
- **UI:** a **Docs** tab in the request editor (after Auth) with Write and
  Preview modes; the same editor in the folder / collection dialog.
  Markdown is rendered without raw HTML (no scripts, no embedded pages).

### Example responses

- Saved from the response viewer: **"Save as example"** (only for a tab
  linked to a saved request), named after the status ("200 OK"), from the
  current response: status, headers, content type, and body (bodies over
  1 MiB are refused with a message; binary bodies are not saved).
- Listed in the Docs tab under the description: open one to view it in the
  same viewer as responses (read only), rename, delete. Saved at once, not
  part of the draft.

### Files and other formats

- banqeer collection files move to **version 2**: optional `description`
  on folders and requests, optional `examples` on requests. Version 1 files
  still import; v1.1 and older apps report a v2 file as "made by a newer
  version" (ADR-0010's rule).
- **Postman:** request / folder descriptions and saved responses map both
  ways (they are no longer skipped).
- **OpenAPI:** operation `description` and tag descriptions map both ways;
  examples map to `responses.<status>.content.<type>.example` on export and
  from `responses` examples on import.

### New dependencies (user approval needed)

| Package | Why | Alternatives |
| --- | --- | --- |
| `react-markdown` + `remark-gfm` | Render the preview (tables, task lists); safe by default (no raw HTML) | `marked` + `DOMPurify` (two libraries, HTML strings); no preview (plain text only) |
| `@codemirror/lang-markdown` | Markdown highlighting in the editor, same CodeMirror family as JSON / XML / HTML | A plain textarea (no highlighting) |

## Alternatives considered

- **Descriptions stored apart from the draft, saved immediately:** two save
  models in one tab (some edits need Cmd+S, some do not) would confuse.
- **Examples inside the draft:** examples can be large and are not edited
  like request fields; a table keeps drafts and tabs light.
- **Rebuilding `0001`:** ruled out (ADR-0015; v1.0.0 has been downloaded).

## Consequences

- The first migration after release; `released_migration_0001_is_frozen`
  keeps guarding `0001`, a new test covers upgrading a v1.1 database.
- From v1.2.0 the app tolerates migrations from a newer version (an older
  app still starts after a downgrade), and development builds use their own
  data folder (`<identifier>.dev`).
- IPC: `RequestDraft` gains `description`; new example commands; collection
  and folder commands accept a description. Contracts in
  `ipc-contracts.md`.
- Delivered in three tasks: **0036** schema, descriptions, and the Docs tab;
  **0037** example responses; **0038** file format v2 and the Postman /
  OpenAPI mappings. Released together as **v1.2.0**.
