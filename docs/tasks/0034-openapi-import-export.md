# 0034. OpenAPI import and export

- Status: In review
- Assigned agent: senior-implementer (Rust codec + UI)
- Related ADRs: 0010, 0014, 0018, 0019
- Related docs: `docs/architecture/ipc-contracts.md#import-and-export`

## Goal

Import OpenAPI 3.0 / 3.1 files (JSON or YAML) as a collection plus an
environment, and export a collection as an OpenAPI 3.0.3 file, from the
OpenAPI card on Settings → Import & export (ADR-0019).

## Scope

In scope:
- `codecs/openapi.rs` (+ tests), commands `openapi_import`,
  `openapi_export`, Zod schemas and wrappers.
- The environment created on import (`baseUrl`), saved through the
  existing environments code.
- The OpenAPI card, notifications with warnings.
- New dependency `serde_yaml_ng` (after approval).
- Docs; `0033` set to Done.

Out of scope:
- Swagger 2.0, external `$ref`s, responses / examples (no fields yet).

## Acceptance criteria

- [x] Rust tests: a 3.0 YAML and a 3.1 JSON document with tags, path /
      query / header parameters, every body kind, `$ref`s (including a
      cycle), every security type; Swagger 2.0 and non-OpenAPI files →
      `parse`; export of a collection (servers, path parameters,
      security without secret values, duplicates counted); export →
      import keeps requests.
- [x] Frontend tests: the card, import and export flows, warnings.
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [ ] Manual check (user): import a real OpenAPI file, select its
      environment, send a request; open an exported file in an OpenAPI
      viewer.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Implementation notes

- Input is tried as JSON, then YAML; YAML is read into `serde_yaml_ng::Value`
  and converted by hand so numeric keys (response codes) become strings.
- Paths are visited in sorted order, operations in banqeer's method order;
  folders follow the document's `tags` list, then first use. Path-level
  parameters are merged with operation parameters (the operation wins).
- JSON bodies use the media example, else a schema sample: `example`,
  `default`, `const`, `enum`, `allOf` merged, first of `oneOf` / `anyOf`,
  placeholders per type and format; depth 8; a `$ref` seen on the current
  path yields `null` (cycles).
- Auth placeholders are variables (`{{token}}`, `{{username}}`,
  `{{password}}`, `{{apiKey}}`); only `baseUrl` is created in the new
  environment.
- Export keys are ordered for reading (`openapi`, `info`, `servers`,
  `tags`, `paths`, `components`; methods get → options). Header parameters
  leave out `Content-Type` and the header the request's auth sets.
