# 0008. Secret handling in the MVP

- Status: Accepted
- Date: 2026-11-27

## Context

Requests and environments contain credentials (API keys, bearer tokens, Basic
passwords). Open question Q3: plaintext in SQLite, OS credential store, or
encryption at rest.

## Decision

- **MVP: secrets are stored in plaintext in the local SQLite database.** This
  is a deliberate MVP choice, approved by the user, and is stated in the README
  so users can decide what to store.
- OS credential store integration (macOS Keychain, Windows Credential Manager,
  Secret Service on Linux) is planned for **Version 2**.
- Mitigations in the MVP:
  - `is_secret` flag on environment variables: masked in the UI (reveal on
    demand), never logged.
  - The UI suggests `{{variables}}` for auth fields.
  - History stores unresolved requests only, so environment secrets do not
    appear in history.
  - Logs and error messages never include header values, bodies, or variable
    values.
  - Collection export warns that auth values are included; cURL export with
    resolved variables warns that secrets may be included.
- Path to V2 without reshaping data now: secret values are only read and
  written by Rust db modules; a later migration can move `is_secret` values to
  the credential store (via a placeholder or a nullable `secret_ref` column)
  without changing IPC shapes.

## Alternatives considered

- **OS credential store now:** best protection, but adds a dependency, Linux
  Secret Service availability problems, and sync issues between two stores
  (export, duplicate, delete). Deferred to V2 by the user.
- **Encrypting the database or columns:** the key would have to live in the
  credential store anyway, or be derived from a password the user must type
  at startup. Adds complexity without solving key storage.

## Consequences

- Anyone with access to the user's account and files can read stored secrets.
  This matches common local API clients and is documented.
- V2 work is contained to the db layer and one migration.
