# 0032. Local-first with optional cloud features (ADR-0017)

- Status: In review
- Assigned agent: main session (architect role)
- Related ADRs: 0002, 0008, 0010, 0017
- Related docs: `CLAUDE.md`, `docs/product/mvp.md`

## Goal

Record the decision that banqeer's core stays local and sign-in free while
optional cloud features (first: publishing docs through banqeer cloud) may
require an account (user decision, 2026-12-12). Documentation only.

## Scope

In scope:
- ADR-0017 (Proposed → Accepted on the user's approval).
- ADR-0002 status note; ADR index.
- `CLAUDE.md` rule 1 and "Current phase"; `docs/product/mvp.md` principles
  and out-of-scope lines.
- Status of `0031` set to Done.

Out of scope:
- Any code, sign-in, or cloud work; Postman and OpenAPI (tasks 0033, 0034).

## Acceptance criteria

- [x] ADR-0017 states the local core, the opt-in cloud rules, the separate
      projects, and the free desktop app.
- [x] The user approves ADR-0017 (status set to Accepted, 2026-12-12).
