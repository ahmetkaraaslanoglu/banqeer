# 0002. Local-first, no backend

- Status: Accepted
- Date: 2026-11-26

## Context

Banqeer is positioned as a private, lightweight alternative to account-based
API clients.

## Decision

- All user data (collections, environments, history, tabs, settings) is stored
  locally in SQLite on the user's machine.
- The MVP has no account system, no hosted backend, no cloud sync, and no
  telemetry.
- The only outbound network traffic is requests the user sends.
- Sharing between machines is done by collection export and import files.

## Consequences

- No server costs or authentication complexity.
- Users are responsible for their own backups (export files).
- Any future sync or telemetry feature requires a new ADR and user approval.
