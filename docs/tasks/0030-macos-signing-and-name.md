# 0030. macOS ad-hoc signing and the lowercase name (v1.0.0)

- Status: In review
- Assigned agent: main session
- Related ADRs: 0012
- Related docs: `README.md`, `branding/README.md`

## Goal

Fix the "banqeer is damaged and can't be opened" message that macOS shows
for the first v1.0.0 build, and write the product name in lowercase,
"banqeer", everywhere it can be (user requests, 2026-12-08). The first
v1.0.0 build was never published (its draft release and tag were
deleted), so the first public release is v1.0.0 with these changes.

## Scope

In scope:
- macOS builds are ad-hoc signed (`bundle.macOS.signingIdentity: "-"`).
  Gatekeeper then shows the normal "cannot verify the developer" prompt,
  which users pass with **Open Anyway**, instead of "damaged".
- README: the macOS steps, and `xattr -cr` for a "damaged" message.
- The name: every "Banqeer" in the repository becomes "banqeer"
  (`productName`, window title, macOS app menu, User-Agent
  `banqeer/x.y.z`, UI text, messages, docs, brand SVG titles).
  Identifiers that must start with a capital letter (the React component
  `BanqeerMark`) keep it.
- Windows: the MSI upgrade code is pinned (Tauri recommends it), so a
  later name change can never make Windows install a second copy instead
  of upgrading.

Out of scope:
- Apple Developer ID signing and notarization (paid), Windows code
  signing.
- Renaming the identifier `dev.banqeer.desktop` (it would move users'
  data).

## Constraints

- No new dependencies; no IPC or schema change.

## Acceptance criteria

- [x] No "Banqeer" left in tracked files except code identifiers.
- [x] `pnpm tauri build` produces `banqeer.app` signed ad hoc
      (`codesign -dv` shows `Signature=adhoc`).
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [ ] Manual check (user): after the v1.0.0 release, download the
      Apple Silicon `.dmg` in a browser, install, and open it with
      **Open Anyway**.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
pnpm tauri build
```

## Implementation notes

- The data directory comes from the identifier, so the rename keeps
  users' data. The log file is now `banqeer.log`.
- MSI upgrade code: UUID v5 (DNS namespace) of `Banqeer.exe.app.x64`
  (Tauri's default for the earlier product name); any fixed value works,
  it must only never change.
