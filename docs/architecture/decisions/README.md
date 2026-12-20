# Architecture Decision Records

Each significant architecture or process decision is recorded as an ADR.

## Rules

- File name: `NNNN-short-title.md`, numbered sequentially.
- Status is one of: `Proposed`, `Accepted`, `Superseded by NNNN`, `Rejected`.
- Only the user moves an ADR to `Accepted`.
- Accepted ADRs are not edited in substance. To change a decision, write a new
  ADR that supersedes the old one and update the old one's status line.
- Agents may draft ADRs with status `Proposed`.

## Index

| ADR | Title | Status |
| --- | --- | --- |
| [0001](0001-technology-stack.md) | Initial technology stack | Accepted |
| [0002](0002-local-first.md) | Local-first, no backend | Accepted |
| [0003](0003-ai-agent-model-policy.md) | AI agent roles and model policy | Accepted |
| [0004](0004-module-structure.md) | Module structure and layering | Accepted |
| [0005](0005-ipc-contracts.md) | Hand-written IPC contracts with fixture tests | Accepted |
| [0006](0006-http-execution-engine.md) | HTTP execution engine, settings, auth, and responses | Accepted |
| [0007](0007-variable-resolution.md) | Environment variable syntax and resolution | Accepted |
| [0008](0008-secret-handling.md) | Secret handling in the MVP | Accepted |
| [0009](0009-persistence.md) | Local persistence details | Accepted (append-only amended by 0015) |
| [0010](0010-import-export.md) | Import and export formats | Accepted |
| [0011](0011-testing-strategy.md) | Testing strategy | Accepted |
| [0012](0012-tooling-and-platforms.md) | Tooling and platform targets | Accepted |

## Template

```markdown
# NNNN. Title

- Status: Proposed
- Date: YYYY-MM-DD

## Context
What problem or force requires a decision?

## Decision
What we will do.

## Alternatives considered
Options and why they were not chosen.

## Consequences
What becomes easier or harder. Follow-up work.
```
| [0013](0013-themes.md) | Light and dark themes | Accepted |
| [0014](0014-environment-groups.md) | Environment groups with inherited variables | Accepted |
| [0015](0015-single-migration-until-release.md) | One editable migration until the first release | Accepted |
| [0016](0016-editor-and-data-settings.md) | Editor and data settings | Accepted |
| [0017](0017-local-first-with-optional-cloud.md) | Local-first with optional cloud features | Accepted |
| [0018](0018-postman-import-export.md) | Postman collection import and export | Accepted |
| [0019](0019-openapi-import-export.md) | OpenAPI import and export | Accepted |
| [0020](0020-descriptions-and-examples.md) | Descriptions and saved example responses | Accepted |
| [0021](0021-local-workspaces.md) | Local workspaces | Accepted |
| [0022](0022-update-check.md) | Checking for new versions | Accepted |
