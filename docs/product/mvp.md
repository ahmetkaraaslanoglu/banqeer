# banqeer MVP Scope

Status: **Approved**. Changes to this scope require user approval.

## Product statement

banqeer is a lightweight, local-first desktop API client for developers. It
lets a developer compose, send, organize, and replay HTTP requests entirely on
their own machine.

## Principles

- **Local-first:** all data lives on the user's machine. The app works offline
  (except for the requests the user sends).
- **Lightweight:** fast startup, small install, low memory use.
- **Predictable:** what you configure is what is sent. No hidden headers beyond
  standard client defaults, and those are visible.
- **Private:** no account needed, no telemetry. Optional cloud features
  after v1.0 (for example publishing docs) require signing in and follow
  ADR-0017; the core never does.

## In scope

### Requests
- HTTP methods: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS
- URL editing with query parameters kept in sync with the URL
- Request headers (add, edit, enable/disable, remove)
- Request bodies: none, JSON, raw (text with selectable content type),
  `application/x-www-form-urlencoded`, `multipart/form-data` (text and file
  fields), binary (single file)
- Authentication, request level only (no inheritance from folders or
  collections): No Auth, Basic, Bearer token, API Key (header or query
  parameter). The auth-generated header overrides a manual header with the
  same name and is shown read-only.
- Send and cancel a request

### Responses
- Status code, status text, total time, response size
- Response headers
- Response body viewer with JSON pretty-printing and syntax highlighting,
  raw view, and safe handling of binary or very large bodies (preview up to
  2 MB, download limit 100 MB, HTML shown as text and never rendered)
- Save a response body to a file, then "Show in Folder" to reveal the saved
  file in Finder, Explorer, or the Linux file manager

### Organization
- Collections containing folders (nestable) and requests
- Create, rename, duplicate, move, and delete collections, folders, requests
- Multiple open request tabs, with unsaved-change indication

### Environments and variables
- Multiple environments, one active at a time
- Key/value variables referenced as `{{name}}` (ADR-0007), with a secret
  flag that masks the value in the UI
- Variable resolution in URL, params, headers, body, and auth fields
- Environment groups (ADR-0014): environments can be grouped (e.g. one group
  per institution); a group's variables are inherited by its environments,
  and an environment's own variable with the same key wins

### History
- Automatic record of sent requests with their responses (metadata at minimum)
- Replay a history entry, or open it in a new tab

### Import and export
- cURL: import a cURL command into a request; export a request as cURL
- Collections: export and import in banqeer's own JSON format (ADR-0010)

### Settings
- Global HTTP settings: request timeout, follow redirects, TLS certificate
  verification (on by default; a prominent warning is shown while it is off)
  (added with user approval, 2026-11-27)
- Appearance: light or dark theme, or follow the operating system (default)
  (ADR-0013, added with user approval, 2026-12-03)
- Settings pages in the main area, listed in the sidebar: General (HTTP),
  Appearance, Shortcuts (a read-only list of keyboard shortcuts), and About
  (version, license, privacy note) (added with user approval, 2026-12-07)
- Editor settings (font size, tab width, line wrapping, JSON pretty-print by
  default, auto-closing brackets) and Data settings (history limit, data
  folder, clear history, reset all data) (ADR-0016, added with user
  approval, 2026-12-07)

### Persistence
- All collections, environments, history, and open tabs persist locally in
  SQLite and survive restarts

## Out of scope for the MVP

- User accounts, login, teams, sharing, or cloud sync (optional cloud
  features are planned after v1.0 under ADR-0017; never required)
- Hosted backend services of any kind (see the line above)
- Telemetry or analytics
- GraphQL-specific tooling, WebSocket, gRPC, SSE, or other non-HTTP protocols
- Scripting (pre-request or test scripts)
- Mock servers, API documentation generation, monitors
- OAuth 2.0 flows, AWS SigV4, Digest, NTLM, or other auth schemes
- Auth inheritance from folders or collections
- Cookie jar (cookies are visible in response headers and can be sent as a
  manual header)
- Insomnia or HAR import (Postman and OpenAPI import / export were added
  after v1.0, ADR-0018 and ADR-0019)
- OS credential store for secrets (planned for Version 2; the MVP stores
  secrets in plaintext locally, ADR-0008)
- Rendering HTML responses as web pages
- Code generation other than cURL
- Plugins or extension system
- Auto-update infrastructure

Any of these may be proposed later through an ADR and user approval.

## Success criteria for the MVP

- A developer can recreate a typical Postman/Insomnia daily workflow (build,
  send, save, switch environment, replay) without an account.
- Data is never sent anywhere except to the endpoints the user requests.
- Works on macOS 10.15+, Windows 10/11, and Linux with WebKitGTK 4.1
  (ADR-0012).
