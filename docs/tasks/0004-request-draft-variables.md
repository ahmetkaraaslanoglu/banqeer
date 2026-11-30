# 0004. Request draft model and variable resolution

- Status: In review
- Assigned agent: senior-implementer (cross-layer: Rust serde models, resolver,
  Zod schemas, contract fixtures)
- Related ADRs: 0004, 0005, 0006, 0007, 0008, 0011
- Related docs: `docs/architecture/ipc-contracts.md#shared-types`,
  `docs/architecture/system-overview.md` (sections 3, 5),
  `docs/architecture/database-schema.md#requests`,
  `docs/architecture/folder-structure.md`

## Goal

Add the shared `RequestDraft` types (method, URL, params, headers, body, auth)
on both sides of the IPC boundary, and the `{{name}}` resolver in
`variables.rs` (ADR-0007). Almost every remaining task depends on these:
`request_save` and the collection tree, history snapshots, the tab session,
cURL import/export, and `http_execute`. Both parts are pure (no database, no
network), so they can be built and tested in isolation before the larger
execution and persistence tasks.

## Scope

In scope:
- `models/request.rs`: `HttpMethod`, `KeyValue`, `RequestBody`,
  `MultipartPart`, `Auth`, `ApiKeyLocation`, `RequestDraft`, with serde shapes
  exactly as in `ipc-contracts.md#shared-types`.
- `variables.rs`: `Variables` (name → value map) and resolution of a single
  string and of a whole `RequestDraft`, returning the names left unresolved.
- Frontend: `lib/ipc/schemas/request.ts` (Zod) with tests.
- Frontend: `lib/variables/tokenize.ts`, the highlighting-only tokenizer that
  follows the same grammar as Rust (ADR-0007), with tests.
- IPC contract fixture `fixtures/ipc/request_draft.json`.
- Doc updates (bootstrap notes and contract file locations only).

Out of scope:
- Environments: `models/environment.rs`, `db::environments`, the
  `environment_*` commands and store (next task). This task's `Variables` is
  built from plain `(key, value)` pairs; loading them from the database comes
  with the environments task.
- Auth application (Basic/Bearer/API Key headers or query), URL and query
  building, percent-encoding, body building, `http_execute` (later task).
- Any IPC command, database read or write, or UI (editor highlighting, hover
  previews).
- Escape syntax and recursive resolution (excluded by ADR-0007).

## Specification

### Rust: `models/request.rs`

All types `Debug, Clone, PartialEq, Eq, Serialize, Deserialize`.

- `HttpMethod`: enum `Get | Post | Put | Patch | Delete | Head | Options`,
  serialized `SCREAMING_SNAKE_CASE` (`"GET"`, ...). Add `as_str()` and
  `Display`. Default `Get`.
- `KeyValue { key: String, value: String, enabled: bool }`, camelCase,
  `deny_unknown_fields`.
- `RequestBody`: `#[serde(tag = "type", rename_all = "camelCase")]`, variants
  `None`, `Json { text }`, `Raw { text, content_type }` (field `contentType`),
  `FormUrlEncoded { fields: Vec<KeyValue> }` (tag `formUrlEncoded`),
  `Multipart { parts: Vec<MultipartPart> }`, `Binary { file_path: Option<String> }`
  (field `filePath`, `null` allowed). Default `None`. Unknown fields rejected
  (`deny_unknown_fields` on each variant struct; if serde does not support it
  on internally tagged enums, enforce with a test and note it).
- `MultipartPart`: `#[serde(tag = "kind", rename_all = "camelCase")]`,
  `Text { key, value, enabled }`, `File { key, file_path, enabled }`
  (field `filePath`, not nullable).
- `ApiKeyLocation`: `Header | Query`, serialized lowercase.
- `Auth`: `#[serde(tag = "type", rename_all = "camelCase")]`, variants
  `None`, `Basic { username, password }`, `Bearer { token }`,
  `ApiKey { key, value, location }` (tag `apiKey`; `location` is serialized as
  `"in"` because `in` is a Rust keyword). Default `None`.
- `RequestDraft { method, url, params: Vec<KeyValue>, headers: Vec<KeyValue>, body: RequestBody, auth: Auth }`,
  camelCase, `deny_unknown_fields`. `Default` is `GET`, empty URL, no params,
  no headers, body `none`, auth `none`.
- No extra validation beyond the serde shape in this task (an empty URL is a
  valid draft; send-time checks belong to `http_execute`).
- `Debug` output of `Auth` and `RequestDraft` may contain secrets; add a doc
  comment that these types must never be logged (ADR-0008). No custom
  `Debug` impl.

### Rust: `variables.rs`

Grammar (ADR-0007, system-overview section 5):
- A reference is `{{`, optional ASCII whitespace, a name of one or more
  characters from `[A-Za-z0-9_.-]`, optional ASCII whitespace, `}}`.
- Names are case-sensitive.
- Text that starts with `{{` but does not match (e.g. `{{}}`, `{{ a b }}`,
  `{{a`, `{{a}`) stays literal and is **not** reported as unresolved.
- Scanning is left to right; when a `{{` at position `i` does not start a
  reference, one character is emitted literally and scanning continues at
  `i + 1`. So `{{{a}}}` resolves to `{` + value of `a` + `}`.
- Single pass: an inserted value is never scanned again.

API:
- `pub struct Variables` wrapping `HashMap<String, String>`.
  - `Variables::empty()` (no active environment: nothing resolves).
  - `Variables::from_pairs(impl IntoIterator<Item = (String, String)>)`;
    with duplicate keys the last one wins (the DB forbids duplicates per
    environment; this only defines behavior).
  - `get(&str) -> Option<&str>`.
- `pub struct Resolution<T> { pub value: T, pub unresolved: Vec<String> }`.
  `unresolved` holds each unknown name once, in order of first occurrence
  (deterministic for the editor and tests).
- `pub fn resolve_str(input: &str, vars: &Variables) -> Resolution<String>`.
- `pub fn resolve_draft(draft: &RequestDraft, vars: &Variables) -> Resolution<RequestDraft>`
  resolves, in this order: URL; param keys and values; header keys and values;
  JSON and raw body text (not `contentType`); form-urlencoded keys and values;
  multipart text part keys and values, and multipart file part keys; all auth
  fields (Basic username/password, Bearer token, API Key key/value).
  Disabled rows are resolved too (cheap, and the draft stays a faithful
  copy); only enabled rows are later sent.
  **Not** resolved: `method`, `enabled` flags, `RequestBody::Raw.content_type`,
  any `file_path`, `ApiKeyLocation`.
- `pub fn references(input: &str) -> Vec<String>`: names referenced in a
  string, deduplicated in order (used by tests now, by cURL export later).
- Resolution never fails and never logs values or names.

### Frontend

`src/lib/ipc/schemas/request.ts` (all objects `z.strictObject`):
- `HttpMethodSchema = z.enum(["GET","POST","PUT","PATCH","DELETE","HEAD","OPTIONS"])`.
- `KeyValueSchema`, `MultipartPartSchema` (discriminated on `kind`),
  `RequestBodySchema` and `AuthSchema` (discriminated on `type`),
  `RequestDraftSchema`; exported `z.infer` types.
- `createEmptyDraft(): RequestDraft` equal to the Rust `Default`.

`src/lib/variables/tokenize.ts`:
- `type VariableToken = { kind: "text"; text: string } | { kind: "variable"; name: string; raw: string; start: number; end: number }`.
- `tokenize(input: string): VariableToken[]` with the same grammar and
  scanning rule as Rust; adjacent text is merged into one token; `start`/`end`
  are UTF-16 offsets into `input` (what CodeMirror uses).
- `variableNames(input: string): string[]`: deduplicated, first-occurrence
  order.
- Display only; no resolution in TypeScript (ADR-0007).

### Contract fixture

`src-tauri/tests/ipc_fixtures.rs` writes `fixtures/ipc/request_draft.json`
as an array of drafts whose first entry is `RequestDraft::default()` and
which together cover every method, every body variant,
both multipart kinds, `binary` with `filePath: null` and with a path, every
auth variant, and API Key with both `in` values. `contract.test.ts` parses
it with `z.array(RequestDraftSchema)` and asserts that the set of body
`type`s, auth `type`s and methods is complete.

## Files expected to change

- `src-tauri/src/models/request.rs` (create)
- `src-tauri/src/models/mod.rs` (modify: `pub mod request;`)
- `src-tauri/src/variables.rs` (modify: replace stub)
- `src-tauri/tests/ipc_fixtures.rs` (modify)
- `fixtures/ipc/request_draft.json` (create, generated)
- `src/lib/ipc/schemas/request.ts` (create)
- `src/lib/ipc/schemas/request.test.ts` (create)
- `src/lib/ipc/contract.test.ts` (modify)
- `src/lib/variables/tokenize.ts` (create)
- `src/lib/variables/tokenize.test.ts` (create)
- `src/lib/variables/.gitkeep` (delete)
- `docs/architecture/ipc-contracts.md` (modify: note under "Shared types"
  with the Rust/TS file locations and the fixture, as done for `app_info`)
- `docs/architecture/folder-structure.md` (modify: bootstrap note that
  `variables.rs` is no longer a stub and `lib/variables` has the tokenizer)
- `docs/tasks/0004-request-draft-variables.md` (this file: status)

Changes outside this list require stopping and asking the main session.

## Constraints

- No new dependencies (no `regex`; the scanner is hand-written).
- Must not change: accepted ADRs, `0001_initial_schema.sql`, existing IPC
  contracts and fixtures, `AppError` shape, the shared types' JSON shape in
  `ipc-contracts.md`.
- No logging of variable names, values, or any draft content.

## Acceptance criteria

- [ ] Rust types serialize to exactly the JSON shapes in
      `ipc-contracts.md#shared-types` and reject unknown fields and unknown
      tags.
- [ ] Tests cover:
  - serde: each method; each body variant and auth variant round trip;
    `apiKey` uses the field name `in`; `binary.filePath` accepts `null`;
    unknown field, unknown `type`/`kind` and lowercase method rejected;
    `RequestDraft::default()` JSON;
  - `resolve_str`: plain text unchanged; single and multiple references;
    whitespace inside braces; names with `_ - .` and digits; case
    sensitivity; unknown name stays literal and is reported once even when
    repeated; invalid forms (`{{}}`, `{{ a b }}`, `{{a`, `{{a}`, `{a}`) stay
    literal and are not reported; `{{{a}}}`; a value containing `{{b}}` is
    inserted literally (no recursion); empty `Variables` resolves nothing;
    non-ASCII text around references is preserved;
  - `resolve_draft`: every resolved field listed above is resolved; method,
    `contentType`, file paths, flags and API Key location are untouched;
    `unresolved` collects across fields in first-occurrence order;
  - `references` deduplication and order;
  - Vitest: schemas accept every variant and reject extra fields, wrong
    discriminators, lowercase method, `null` multipart `filePath`;
    `createEmptyDraft` parses and matches the Rust default fixture entry;
    tokenizer mirrors the Rust grammar cases above, including offsets for a
    string with non-ASCII characters and `{{{a}}}`;
  - contract fixture `request_draft.json` parses and is complete.
- [ ] `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
      `cargo test` pass; `pnpm typecheck && pnpm lint && pnpm test` pass.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Notes for the reviewer

- Rust and TypeScript grammars must agree; compare the two test case lists.
- Scanner works on `char` boundaries (no byte slicing inside multi-byte
  characters); offsets in TS are UTF-16.
- `resolve_draft` must not resolve file paths (ADR-0007) and must not touch
  `contentType`.
- No `Debug` print or log of drafts or variables anywhere.

## Implementation notes

- serde's `deny_unknown_fields` on an internally tagged enum does not reject
  extra fields on **unit** variants (`{"type":"none","x":1}` was accepted).
  `RequestBody::None` and `Auth::None` are therefore empty struct variants
  (`None {}`) with a manual `Default`; the JSON stays `{"type":"none"}`.
- `HttpMethod::ALL` was added (used by tests and the fixture).
- `Variables` has no `Debug` impl on purpose, so it cannot be printed.
