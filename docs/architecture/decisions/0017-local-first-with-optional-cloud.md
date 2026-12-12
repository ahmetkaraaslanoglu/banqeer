# 0017. Local-first with optional cloud features

- Status: Accepted
- Date: 2026-12-12
- Updates: [ADR-0002](0002-local-first.md)

## Context

ADR-0002 made banqeer local-first with no accounts, no hosted backend, no
cloud sync, and no telemetry. v1.0.0 shipped that way. The next major
feature is publishing a collection as an API documentation site that a team
edits in a web admin panel and serves on its own domain (user decision,
2026-12-12). That needs a hosted service ("banqeer cloud", a separate,
private project) and an account.

The user wants the desktop app to stay free, open source, and fully usable
without an account; only cloud features may require signing in. A
sign-in-free core is also what sets banqeer apart from account-based API
clients.

## Decision

**The core stays local.** Without signing in, the desktop app works fully
and offline: requests, collections, environments, history, tabs, settings,
and every import / export. No core feature ever requires an account. All
user data lives in the local database, which stays the source of truth.

**No telemetry or analytics,** signed in or not.

**Cloud features are optional and follow these rules:**

1. **Opt-in.** Until the user signs in, the app sends nothing to banqeer's
   servers. Signed out, it behaves exactly like v1.0.0.
2. **Only on an explicit action.** Data leaves the machine only when the
   user runs a cloud action (for example "Publish to docs"), and only what
   that action names (the chosen collection). No background upload or sync.
3. **Secrets never leave.** Before upload, secret variable values, auth
   values (tokens, passwords, API keys), history, and responses are removed;
   only variable names such as `{{token}}` remain.
4. **The user sees what is sent.** A cloud action shows a summary of what
   will be uploaded before it runs.
5. **Signing out is always possible.** It deletes the cloud token; local
   data is untouched.
6. **The cloud token lives in the OS credential store** (macOS Keychain,
   Windows Credential Manager, Secret Service on Linux), never in the
   database or logs.
7. **Through Rust.** Calls to the cloud go through the Rust layer
   (`reqwest`), like user requests; the webview never calls the cloud
   directly. Sign-in opens the system browser (OAuth with PKCE, no client
   secret in the app) and returns through a `banqeer://` link.

**Separate projects.** The desktop app (this repository, MIT) and banqeer
cloud (separate, private repository) share two documented contracts: the
collection file format (ADR-0010) and the cloud API description. The
desktop code that talks to the cloud is public; security must not depend on
hiding it (no secrets in the client, all checks on the server).

**The desktop app stays free.** Cloud pricing is not decided by this ADR.

## Alternatives considered

- **Keep ADR-0002 as is (no cloud ever):** a static-site export could still
  produce docs, but there would be no admin panel, preview, or hosted
  publishing, which is the planned headline feature.
- **Make the app cloud-first with required sign-in:** removes banqeer's main
  difference from account-based clients, adds cost and privacy burden, and
  repeats a change that pushed users away from other tools.
- **Fork the desktop app into a separate cloud edition:** two diverging
  codebases to maintain; every fix twice.

## Consequences

- ADR-0002 is updated: its "no accounts, no hosted backend" applies to the
  core; optional cloud features follow this ADR. Rule 1 in `CLAUDE.md` and
  the principles in `docs/product/mvp.md` change to match.
- Each cloud feature (sign-in, publishing) needs its own ADR and task, with
  the IPC contracts, the credential-store work (ADR-0008's Version 2), and
  tests for the "nothing is sent when signed out" and "secrets are stripped"
  rules.
- banqeer cloud gets its own architecture decisions in its own repository.
- Postman and OpenAPI import / export are local features and do not depend
  on this ADR.
