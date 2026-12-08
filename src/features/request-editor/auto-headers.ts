import type { Auth, RequestDraft } from "@/lib/ipc/schemas/request";

/**
 * Headers banqeer adds on its own, mirroring Rust (`http/client.rs`,
 * `http/build.rs`, `http/auth.rs`) so the user sees what is sent. Auth
 * values are never shown.
 */
export type AutoHeader = { name: string; value: string };

export type AutoHeaders = {
  rows: AutoHeader[];
  /** Notes for manual header rows (by index) that will not be sent as typed. */
  notes: Partial<Record<number, string>>;
};

export const REPLACED_BY_AUTH = "Replaced by Auth";
export const REPLACED_BY_MULTIPART = "Replaced by the multipart boundary";

function authHeaderName(auth: Auth): string | null {
  switch (auth.type) {
    case "basic":
    case "bearer":
      return "Authorization";
    case "apiKey":
      return auth.in === "header" && auth.key !== "" ? auth.key : null;
    case "none":
      return null;
  }
}

function authHeaderValue(auth: Auth): string {
  if (auth.type === "basic") return "Basic …";
  if (auth.type === "bearer") return "Bearer …";
  return "from Auth";
}

function bodyContentType(draft: RequestDraft): string | null {
  const { body } = draft;
  switch (body.type) {
    case "json":
      return "application/json";
    case "formUrlEncoded":
      return "application/x-www-form-urlencoded";
    case "binary":
      return "application/octet-stream";
    case "raw":
      return body.contentType.trim() === "" ? null : body.contentType.trim();
    case "multipart":
      return "multipart/form-data; boundary=…";
    case "none":
      return null;
  }
}

export function autoHeaders(draft: RequestDraft, appVersion: string | null): AutoHeaders {
  const notes: Partial<Record<number, string>> = {};
  const manual = new Set<string>();
  const authName = authHeaderName(draft.auth);
  const multipart = draft.body.type === "multipart";

  draft.headers.forEach((row, index) => {
    if (!row.enabled || row.key === "") return;
    const name = row.key.toLowerCase();
    if (authName !== null && name === authName.toLowerCase()) {
      notes[index] = REPLACED_BY_AUTH;
    } else if (multipart && name === "content-type") {
      notes[index] = REPLACED_BY_MULTIPART;
    }
    manual.add(name);
  });

  const rows: AutoHeader[] = [];
  const addDefault = (name: string, value: string) => {
    if (!manual.has(name.toLowerCase())) rows.push({ name, value });
  };
  addDefault("User-Agent", appVersion === null ? "banqeer" : `banqeer/${appVersion}`);
  addDefault("Accept", "*/*");
  addDefault("Accept-Encoding", "gzip, br, deflate");

  const contentType = bodyContentType(draft);
  if (contentType !== null) {
    if (multipart) rows.push({ name: "Content-Type", value: contentType });
    else addDefault("Content-Type", contentType);
  }
  if (authName !== null) rows.push({ name: authName, value: authHeaderValue(draft.auth) });
  return { rows, notes };
}
