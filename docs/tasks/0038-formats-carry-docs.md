# 0038. Collection files v2; Postman and OpenAPI carry docs

- Status: In review
- Assigned agent: senior-implementer (Rust codecs)
- Related ADRs: 0010, 0018, 0019, 0020
- Related docs: `docs/architecture/ipc-contracts.md#import-and-export`

## Goal

Make every import and export carry descriptions and saved examples, so
documentation is not lost when collections move between machines or tools
(ADR-0020). Last task before v1.2.0.

## Scope

In scope:
- banqeer collection files **version 2**: folder `description`, request
  `description` (in the draft), request `examples`; empty ones left out;
  version 1 still read; version 3+ reported as "newer version".
- Export / import of folder descriptions and examples in the database layer.
- Postman: folder and request descriptions; saved responses ⇄ examples.
- OpenAPI: operation descriptions; tag descriptions ⇄ folder descriptions;
  response examples ⇄ examples (grouped by status code and media type).
- Docs; `0037` set to Done.

Out of scope:
- New UI (the Import & export page text mentions descriptions and saved
  responses).

## Acceptance criteria

- [x] Rust tests: v2 encode / decode (empty parts left out, names and
      descriptions normalized), v1 still read, v3 refused; database export ⇄
      import keeps folder / request descriptions and examples; Postman and
      OpenAPI read and write descriptions and examples, and round trip.
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [ ] Manual check (user): export a collection with descriptions and
      examples, import it back; import a Postman export with saved
      responses; export as OpenAPI and open it in editor.swagger.io.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Implementation notes

- Files are always written as version 2; a file without descriptions or
  examples has the same content as before apart from `"version": 2`.
- An imported example over 1 MiB fails the import with `parse` (nothing is
  written); a blank example name becomes "Example".
- Postman: a response's `code` (default 200), `status`, `header`, and
  `body`; the content type comes from its `Content-Type` header. Export adds
  `_postman_previewlanguage: json` for JSON examples. Descriptions and
  examples are no longer listed as skipped.
- OpenAPI import: examples come from numeric response codes only (`2XX`
  and `default` have none): a media type's `example`, or each named entry
  of `examples` (local refs followed); the response `description` becomes
  the status text and, when there is no example name, the example name.
  Export: examples grouped by status code, then media type (parameters
  stripped); one gives `example`, several give named `examples`; JSON
  bodies are written as JSON when they parse. Requests without examples
  keep the `default` placeholder response. Folder tags are listed even when
  the folder has no direct requests, so their descriptions are kept.
