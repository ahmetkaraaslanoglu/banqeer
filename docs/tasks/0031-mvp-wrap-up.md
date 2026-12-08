# 0031. MVP wrap-up

- Status: In review
- Assigned agent: main session
- Related ADRs: 0011, 0012
- Related docs: `CLAUDE.md`, `docs/agents/workflow.md`

## Goal

Close the MVP after the v1.0.0 release (user request, 2026-12-08): keep
the project instructions true to the current state and run the checks on
every pull request. No app change, so no new build or release.

## Scope

In scope:
- `CLAUDE.md` "Current phase": v1.0.0 released; bug fixes within the MVP;
  next-version work needs approval and an ADR; branch and migration rules.
- `.github/workflows/checks.yml`: on pull requests into `development` or
  `main`, run typecheck, lint, Vitest, frontend build, `cargo fmt --check`,
  clippy, and `cargo test` on Ubuntu 22.04. Only GitHub's own actions
  (`checkout`, `setup-node`); pnpm through Corepack.
- Status of `0030` set to Done.

Out of scope:
- Next-version features (keychain, Postman import, proxy, environment
  export, update notice).

## Acceptance criteria

- [x] `CLAUDE.md` no longer says that no code exists.
- [ ] The Checks workflow passes on this task's pull request.

## Implementation notes

- The Rust checks run after `pnpm build` because the crate embeds the
  built frontend (`frontendDist`).
