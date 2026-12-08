# 0027. Error presentation: toasts and request error card

- Status: In review
- Assigned agent: senior-implementer (cross-feature UI)
- Related ADRs: 0005, 0006, 0008, 0011
- Related docs: `docs/architecture/ipc-contracts.md#errors`

## Goal

Make errors easy to read and to place (user request, 2026-12-07):
operation errors become notifications in the bottom right; a request that
got no response shows a clear card in the response area that reads as
Banqeer's message, not the server's; form errors stay next to their
fields.

## Scope

In scope:
- Toasts (`components/ui/toaster.tsx`, `lib/toast.ts`): radix `Toast` (in
  `radix-ui`, no new dependency), bottom right, stacked.
- Store errors shown as toasts instead of inline lines: collections,
  environments, history, tabs (the bar under the tab bar), HTTP / UI /
  data settings, response actions (copy, save, reveal). Import / export
  results and cURL import notes become toasts too.
- Request error card in the response viewer, per error kind, with the
  attempted address and actions.
- Startup error screen: same card style.

Out of scope:
- Rust messages (kept; titles and hints are added in the UI).
- Field validation in dialogs and forms (environment editor, save / move
  dialogs, cURL dialog, timeout field) — stays inline.
- The TLS banner (a state, not an error).

## Specification

### Toasts

- `toast.error(title, detail?)`, `toast.success(title, detail?)`,
  `toast.info(title, detail?)` from `lib/toast.ts` (a small Zustand
  queue); `<Toaster />` once in `app-shell.tsx`.
- Look: a card (icon, title, optional detail, close button), bottom right,
  16 px from the edges, newest at the bottom, at most 3 visible.
- Errors stay until closed; success / info close after 4 s (paused on
  hover). Screen readers: errors are assertive, others polite.
- `app/error-toasts.ts` subscribes to each store's `error`; a new error
  becomes a toast with the store's title ("Couldn't update collections",
  "… environments", "… history", "… the request tab", "Couldn't save
  settings", "Data action failed") and the Rust message as detail, then
  the store error is cleared. Inline error lines and the tabs error bar
  are removed.
- Results: "Collection exported" (file name), "Collection imported"
  (name), "Imported from cURL" (ignored options listed), "Copied as cURL";
  failures: "Couldn't import cURL", "Couldn't copy".

### Request error card (`response-viewer/request-error.tsx`)

- Status row: a neutral "No response" badge instead of a status code.
- Card: icon (unplugged), title by kind, a line "Banqeer couldn't get a
  response — this message comes from Banqeer, not from the server.", the
  Rust message, a hint, the attempted address (the URL with variables
  filled from the active environment; secret values shown as `••••••`),
  and actions:
  - `dns`: "Couldn't find the server" — "Check the host name. If it comes
    from a variable, check that variable's value.";
  - `connect`: "Couldn't connect to the server" — "The server may be down,
    or the port may be wrong.";
  - `timeout`: "The request timed out" — action "Change timeout" (opens
    Settings → General);
  - `tls`: "The certificate isn't trusted" — action "Open settings";
  - `tooManyRedirects`: "Too many redirects";
  - `bodyTooLarge`: "The response is too large";
  - `other` / `io` / anything else: "The request failed".
  - Always: "Retry" (sends again).
- Cancelled requests keep the short "Request cancelled" line.

## Files expected to change

- `src/lib/toast.ts`, `src/components/ui/toaster.tsx`,
  `src/app/error-toasts.ts` (create, with tests)
- `src/features/response-viewer/request-error.tsx`, `error-text.ts`,
  `attempted-address.ts` (create, with tests); `response-viewer.tsx`,
  `response-actions.tsx`
- `src/features/collections/save-dialog.tsx`, `move-dialog.tsx` (keep their
  errors in the dialog and clear the store error)
- Inline error removal: `collection-tree.tsx`, `environment-list.tsx`,
  `history-list.tsx`, `app-shell.tsx` (tabs bar, startup), settings pages
  (`http-settings.tsx`, `appearance.tsx`, `editor-page.tsx`,
  `data-page.tsx`); import / export notices → toasts (`url-bar.tsx`,
  `copy-curl-menu.tsx`, `curl-import-dialog.tsx`, `collection-files.ts`;
  `tab-notice.tsx`, `collections-notice.tsx` removed) (+ tests)
- `docs/architecture/folder-structure.md`, this file; status of `0026`
  set to Done

## Constraints

- No new dependencies; no Rust or IPC change.
- Never put secret values in toasts or the error card.
- Our own look; quick `Hint` tooltips; accessible names.

## Acceptance criteria

- [x] Tests cover: toast queue (kinds, auto close, max visible, close);
      store errors → toasts and cleared; no inline error lines left;
      request error card per kind (title, hint, actions, masked address,
      "No response" badge, Retry); import / export and cURL results as
      toasts.
- [x] Rust checks and `pnpm typecheck && pnpm lint && pnpm test` pass.
- [x] Manual check (user): send to an unknown host, a closed port
      (`http://localhost:1`), with a 1 s timeout to
      `https://httpbin.org/delay/3`, and to `https://self-signed.badssl.com/`;
      cause an app error (e.g. import a non-collection JSON) and see the
      toast.

## Validation commands

```bash
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
pnpm typecheck && pnpm lint && pnpm test
```

## Implementation notes

- `watchStoreErrors` waits one task (`setTimeout(0)`) before turning a
  store error into a notification: dialogs that show the error on their
  own fields (save, move, environment editor, cURL import) read and clear
  it right after the failed action, so no notification is shown for them.
  It runs only after startup, so the startup screen keeps its error.
- The tabs error bar under the tab bar, the cURL notice under the URL bar,
  and the Collections result line are gone; their messages are
  notifications now.
- Response actions (copy, save, show in folder) report through
  notifications; a saved file also gets a "Response saved" notification.
- The attempted address is a preview made in the UI (variables filled,
  secrets masked, unknown names kept); Rust still resolves what is sent.
- The startup error screen uses the same card style ("Banqeer couldn't
  start", the message, Retry).

