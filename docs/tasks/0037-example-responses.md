# 0037. Saved example responses

- Status: In review
- Assigned agent: senior-implementer (Rust + UI)
- Related ADRs: 0020
- Related docs: `docs/architecture/ipc-contracts.md#examples`,
  `docs/architecture/database-schema.md#request_examples`

## Goal

Keep real responses as examples of a saved request ("Save as example"),
and list, view, rename, and delete them in the Docs tab (ADR-0020).

## Scope

In scope:
- Commands `example_list`, `example_create`, `example_rename`,
  `example_delete` on the `request_examples` table (migration `0002`).
- Duplicating a request, folder, or collection copies its examples;
  deleting a request deletes them (foreign key).
- "Save as example" next to the response actions; examples list, viewer,
  and rename dialog in the Docs tab.
- Docs; `0036` set to Done.

Out of scope:
- Examples in collection files and in Postman / OpenAPI (task 0038).
- Examples from history responses.

## Acceptance criteria

- [x] Rust tests: create (name trimmed, placed last), list, rename,
      delete; unknown request / example → `not_found`; blank name and
      bodies over 1 MiB → `validation`; duplicates copy examples; deleting
      the request removes them.
- [x] Frontend tests: the blocker rules, saving from the response, the
      list (load, open, rename, delete), failures as notifications.
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [ ] Manual check (user): send a saved request, "Save as example",
      open it in the Docs tab, rename and delete it.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Implementation notes

- The example is named "<status> <status text>" (for example "201
  Created") and saved at once; rename it in the Docs tab.
- "Save as example" is disabled, with the reason in its tooltip, for an
  unsaved request, a binary body, a truncated preview, or a body over
  1 MiB. It is not shown for responses opened from history.
- The raw body is stored (not the pretty view); the viewer pretty-prints
  JSON and highlights by content type, read only, with Body and Headers.
- Examples are loaded per request when its Docs tab is shown and kept in
  memory; failures are notifications.
- Copying examples on duplicate happens in `copy_request_row`, so request,
  folder, and collection duplicates all carry them.
