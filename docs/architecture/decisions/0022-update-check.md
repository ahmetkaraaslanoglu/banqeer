# 0022. Checking for new versions

- Status: Accepted
- Date: 2026-12-20
- Related: ADR-0002 / 0017 (local-first, no hidden network use), ADR-0012

## Context

Builds are not code-signed and have no auto-updater, so users only learn
about a new version by visiting GitHub. The user wants (2026-12-20) a manual
"check for updates" and an optional daily automatic check that notifies when
a new version exists. banqeer must not contact any server on its own unless
the user allows it (ADR-0017).

## Decision

- **What is asked:** `GET https://api.github.com/repos/ahmetkaraaslanoglu/banqeer/releases/latest`
  from Rust (reqwest), with `User-Agent: banqeer/<version>`, a 10 s
  timeout, and nothing else: no ids, counters, or data. Drafts and
  pre-releases are not returned by that endpoint.
- **Comparison:** the release tag (`v1.4.0`) against the app version as
  numbers (major, minor, patch).
- **Manual:** Settings → About → **Check for updates**: always allowed
  (an explicit action); shows "You're up to date" or "banqeer x.y.z is
  available" with **Download**, which opens the release page through
  `app_open_link` (a fixed address, ADR-0018's rule).
- **Automatic (opt-in):** setting **Check for updates automatically**,
  stored as `update.autoCheck` (`null` = not asked yet). After startup,
  if it is `null`, the app asks once ("Check for updates automatically?").
  When on, it checks at most once per 24 hours (`update.lastCheckedAt`)
  and shows a notification with **Download** when a newer version exists,
  once per version (`update.lastNotifiedVersion`). A failed automatic check
  is silent.
- **Commands:** `update_check` → `{ currentVersion, latestVersion, available }`;
  `update_settings_get` / `update_settings_update`.
- **Out of scope:** downloading or installing updates (Tauri updater).

## Alternatives considered

- **Automatic check on by default:** convenient, but contacts GitHub
  without the user's consent.
- **Tauri updater plugin (install in place):** needs signed update
  manifests and more release work; can follow later.

## Consequences

- The only network traffic banqeer starts by itself, and only when the
  user turned it on; documented in the README's Privacy section.
- `AppLink` gains `releases` (the latest release page).
