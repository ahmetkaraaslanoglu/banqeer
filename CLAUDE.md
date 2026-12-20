# banqeer: Claude Code Instructions

banqeer is a lightweight, local-first desktop API client (Tauri 2 + React + Rust).
It is an independent, MIT-licensed open-source project.

## Current phase

Released: **v1.0.0** (the MVP, tasks 0001–0031), **v1.1.0** (Postman and
OpenAPI import / export on Settings → Import & export, kept low-key; tasks
0033–0035, ADRs 0017–0019), and **v1.2.0** (descriptions, the Docs tab, and
saved example responses, carried by every import / export; migration `0002`;
tasks 0036–0039, ADR-0020), and **v1.3.0** (local workspaces, the update
check, and a first window sized for the screen; tasks 0040–0042, ADRs
0021–0022). The desktop app is now in maintenance: bug fixes only. Next:
publishing docs through banqeer cloud (a separate, private Laravel project;
ADR-0017), which needs its own ADRs first.

- Branches: `task/NNNN-*` from `development`; `main` holds released
  versions only. Releases: `README.md` → Development → Releasing.
- Database: migration `0001` is frozen (ADR-0015); a schema change is a new
  migration that keeps user data (ADR-0009).
- The product name is written in lowercase: "banqeer".

## Where things live

- Product scope: `docs/product/mvp.md`
- Architecture: `docs/architecture/` (overview, folder structure, database, IPC,
  planned dependencies)
- Approved decisions (ADRs): `docs/architecture/decisions/`
- Agent workflow: `docs/agents/workflow.md`
- Task specs: `docs/tasks/` (use `TASK_TEMPLATE.md`)

Read the relevant document before working in an area. Do not duplicate its
content here.

## Non-negotiable rules

1. **Local-first.** The app works fully without an account and offline; no
   telemetry. Optional cloud features (sign-in, publishing docs) follow
   ADR-0017: opt-in, only on an explicit action, secrets never uploaded.
2. **Scope is fixed.** Do not add features beyond `docs/product/mvp.md` without
   user approval.
3. **Approved decisions are binding.** If a change conflicts with an accepted
   ADR, stop, explain the conflict, and ask for approval. Never change an
   approved decision silently. A new or changed decision gets a new ADR.
4. **No commits.** Never run `git commit` or `git push` unless the user asks in
   that moment. The user reviews and commits.
5. **No permission bypass.** Do not use or suggest `bypassPermissions` or
   `--dangerously-skip-permissions`.
6. **No new dependencies without approval.** List the package, why it is needed,
   and alternatives before adding it.
7. **Secrets stay private.** Never log, print, or commit credentials, tokens, or
   real `.env` contents.

## Git

Git operations are performed by the user only.

- Never run `git init`, `git add`, `git commit`, `git push`, `git merge`,
  `git checkout`, or `git switch`.
- Never create, delete, or switch branches.
- Never add, change, or remove remotes (GitHub or any other).
- Read-only commands such as `git status`, `git diff`, and `git log` are
  allowed.
- Do not perform any other Git operation unless the user explicitly asks for
  it in that moment.

## Engineering rules (apply once code exists)

- HTTP requests are executed in Rust (`reqwest`), never from the webview.
- All database access goes through the Rust layer (`SQLx`). The frontend never
  touches SQLite directly.
- Every IPC payload crossing the boundary is validated with Zod on the frontend
  and typed with serde on the Rust side. Contracts live in
  `docs/architecture/ipc-contracts.md`.
- TypeScript runs in strict mode. Avoid `any`.
- New behavior ships with tests (Vitest for frontend, `cargo test` for Rust).

## Agents and models

The main session (opus) plans, delegates, and reviews. Subagents live in
`.claude/agents/`:

| Agent | Model | Use for |
| --- | --- | --- |
| `architect` | opus | Architecture analysis, ADR proposals, risks |
| `implementer` | haiku | Small, fully specified tasks |
| `senior-implementer` | sonnet | Complex, cross-layer, or native work |
| `reviewer` | sonnet | Read-only review of changes |

Use model aliases only (`opus`, `sonnet`, `haiku`). No external model providers.
Follow `docs/agents/workflow.md` for the end-to-end flow.
