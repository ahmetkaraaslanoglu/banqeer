# 0019. OpenAPI import and export

- Status: Accepted
- Date: 2026-12-12
- Updates: [ADR-0010](0010-import-export.md)

## Context

OpenAPI is the common way APIs are described: many backends generate an
OpenAPI file, and most documentation and code-generation tools read one.
The user decided (2026-12-12) to add OpenAPI import and export next to
Postman, on the same low-key Settings page (ADR-0018). It is also a
foundation for the planned documentation feature (ADR-0017).

## Decision

- **Versions:** import **OpenAPI 3.0 and 3.1**, as **JSON or YAML**.
  Swagger 2.0 is refused with a clear message (convert it first). Export
  writes **OpenAPI 3.0.3**, as YAML or JSON by the chosen file extension
  (`.yaml` / `.yml` / `.json`, default YAML).
- **In Rust:** `codecs/openapi.rs` converts between the document and the
  collection-file model, reusing the native import and export paths, like
  Postman. YAML needs one new crate (below).
- **Import mapping:**
  - Folders by an operation's first **tag** (in the document's tag order);
    untagged operations at the collection root. Name: `summary`, else
    `operationId`, else `METHOD /path`.
  - URL: `{{baseUrl}}` + path, path parameters `{id}` → `{{id}}` (shown as
    variables to fill). An **environment** named after the API is created
    with `baseUrl` set to the first server (server variables filled with
    their defaults), so requests work after selecting it.
  - Query and header parameters → params and headers; value from
    `example` / `default` / first `enum` value; required ones enabled,
    optional ones disabled. Cookie parameters skipped.
  - Body from `requestBody` (first of JSON, form, multipart, other):
    JSON → JSON body from the example, else a sample built from the schema
    (types, `enum`, `example`, `default`; `$ref` resolved; depth-limited,
    cycles stopped); form → fields; multipart → text and file parts
    (`format: binary` = file); other types → raw.
  - Auth from the operation's (else the document's) first security
    requirement: HTTP basic → Basic `{{username}}` / `{{password}}`, HTTP
    bearer → Bearer `{{token}}`, API key in header or query → API Key
    `{{apiKey}}`. OAuth 2, OpenID Connect, and cookie keys → No Auth,
    counted.
  - Only local `$ref`s (`#/...`) are followed; others are counted.
  - Skipped and counted: descriptions, responses and their examples,
    callbacks, webhooks, cookie parameters, external refs, unsupported
    auth.
- **Export mapping:** `info.title` = collection name, `info.version`
  `1.0.0`. Each request becomes an operation: path from the URL
  (`{{x}}`, `:x` segments → `{x}` path parameters), a leading `{{var}}`
  or `scheme://host` becomes the server (`{var}` server variable for
  `{{var}}`), `summary` = request name, `tags` = folder path. Enabled
  and disabled query parameters and headers (not `Content-Type` or auth
  headers) become parameters with examples; bodies become `requestBody`
  with an example; auth becomes `securitySchemes` and `security`.
  **Secret values are never written** (OpenAPI has no place for them).
  Two requests with the same method and path: the first is kept, the rest
  counted. A placeholder `default` response is written (required by the
  spec).
- **Limits:** 50 MiB, folder depth as native import, schema sample depth
  limited.
- **Placement:** an **OpenAPI** card on Settings → Import & export, under
  Postman: "Import an OpenAPI file" and "Export as OpenAPI".
- **Commands:** `openapi_import { filePath } → { collection, environment,
  warnings }` and `openapi_export { collectionId, filePath } → { warnings
  }`.
- **New dependency (user approval needed):** `serde_yaml_ng` (Rust, MIT),
  to read and write YAML. Alternatives: `serde_norway` (another
  `serde_yaml` fork), `saphyr` + `serde-saphyr` (newer, YAML 1.2, less
  used), JSON only (no dependency, but most OpenAPI files are YAML).

## Alternatives considered

- **JSON only:** no dependency, but most published OpenAPI files are YAML.
- **Server URL written into every request:** works without an
  environment but repeats the host everywhere and breaks switching
  between servers.
- **Swagger 2.0 support:** older and mostly superseded; can be added later.

## Consequences

- People with an existing API description can open it as a working
  collection in one step; collections can be handed to any OpenAPI tool
  without leaking tokens.
- `docs/product/mvp.md` and ADR-0010 note the addition.
