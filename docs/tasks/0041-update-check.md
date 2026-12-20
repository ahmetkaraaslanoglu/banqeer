# 0041. Update check

- Status: In review
- Assigned agent: main session
- Related ADRs: 0017, 0018, 0022

## Goal

Manual and optional daily automatic checks for a new banqeer version, with
a notification and a Download button (ADR-0022).

## Acceptance criteria

- [x] Rust tests: version comparison; parsing the GitHub answer; update
      settings read / write with defaults; `releases` link.
- [x] Frontend tests: About card (check, up to date, available, failure,
      toggle); the one-time question; the daily rule and once-per-version
      notification.
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [ ] Manual check (user): Check for updates in About; turn on the
      automatic check.

## Implementation notes

- Rust uses its own small reqwest client (10 s timeout, `User-Agent:
  banqeer/<version>`), not the user's HTTP settings, so a proxy or TLS
  setting for APIs never affects the check and vice versa.
- After startup the frontend loads the update settings: `autoCheck: null`
  shows the one-time question; `true` checks when 24 hours have passed
  since `lastCheckedAt`. Turning the setting on (question or switch) checks
  right away when due.
- A new version is announced with a notification that stays until closed,
  with a **Download** button (opens the latest release page), once per
  version (`lastNotifiedVersion`). Automatic failures are silent; manual
  failures are notifications.
- Notifications gained an optional action button and a "stays" flag
  (`toast.action`).
