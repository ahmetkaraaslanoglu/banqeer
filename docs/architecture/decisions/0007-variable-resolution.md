# 0007. Environment variable syntax and resolution

- Status: Accepted
- Date: 2026-11-27

## Context

Requests reference environment variables. Send and cURL export must resolve
them identically. Open question Q5.

## Decision

- Syntax `{{name}}`, whitespace inside braces ignored; names use letters,
  digits, `_`, `-`, `.`.
- Resolution happens **only in Rust** (`variables.rs`), from the enabled
  variables of the selected environment.
- Single pass, no recursion; no escape syntax.
- Unknown variables stay literal; their names are returned in
  `unresolvedVariables` and highlighted in the editor.
- Resolved: URL, params, headers, JSON/raw body text, form fields, multipart
  text parts, auth fields. Not resolved: file paths.
- The frontend has a tokenizer for highlighting and hover previews only.
- No global or collection-level variables in the MVP.

## Alternatives considered

- **Recursive resolution:** convenient (`{{baseUrl}}` built from `{{host}}`),
  but needs cycle detection and makes results harder to predict.
- **Failing the request on unknown variables:** strict, but blocks requests
  where `{{` is legitimate content.
- **Resolving in TypeScript:** would duplicate logic needed in Rust for cURL
  export, and risk the two disagreeing.
- **Other syntaxes (`${name}`):** collide with JavaScript template strings in
  bodies; `{{name}}` matches user expectations from other API clients.

## Consequences

- One implementation, unit-tested in Rust.
- Literal `{{x}}` in a body cannot be escaped in the MVP; a later ADR can add
  escaping if users need it.
