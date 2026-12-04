import type { CodeLanguage } from "@/components/editor/code-editor";
import type { Auth, RequestBody } from "@/lib/ipc/schemas/request";

export type BodyType = RequestBody["type"];
export type AuthType = Auth["type"];

export const BODY_TYPES: readonly { value: BodyType; label: string }[] = [
  { value: "none", label: "None" },
  { value: "json", label: "JSON" },
  { value: "raw", label: "Raw" },
  { value: "formUrlEncoded", label: "Form URL Encoded" },
  { value: "multipart", label: "Multipart Form" },
  { value: "binary", label: "Binary" },
];

export const AUTH_TYPES: readonly { value: AuthType; label: string }[] = [
  { value: "none", label: "No Auth" },
  { value: "basic", label: "Basic" },
  { value: "bearer", label: "Bearer Token" },
  { value: "apiKey", label: "API Key" },
];

export const RAW_CONTENT_TYPES = [
  "text/plain",
  "application/xml",
  "text/html",
  "application/javascript",
  "text/csv",
] as const;

export function bodyTypeLabel(type: BodyType): string {
  return BODY_TYPES.find((entry) => entry.value === type)?.label ?? type;
}

export function authTypeLabel(type: AuthType): string {
  return AUTH_TYPES.find((entry) => entry.value === type)?.label ?? type;
}

/** A new JSON body: braces with room in between. */
export const EMPTY_JSON = "{\n  \n\n}";

/** The body after choosing `type`; JSON and Raw keep the text, an empty JSON body starts as `EMPTY_JSON`. */
export function switchBody(current: RequestBody, type: BodyType): RequestBody {
  if (current.type === type) return current;
  const text = current.type === "json" || current.type === "raw" ? current.text : "";
  switch (type) {
    case "none":
      return { type: "none" };
    case "json":
      return { type: "json", text: text === "" ? EMPTY_JSON : text };
    case "raw":
      return { type: "raw", text, contentType: "text/plain" };
    case "formUrlEncoded":
      return { type: "formUrlEncoded", fields: [] };
    case "multipart":
      return { type: "multipart", parts: [] };
    case "binary":
      return { type: "binary", filePath: null };
  }
}

/** The auth after choosing `type`, starting empty. */
export function emptyAuth(type: AuthType): Auth {
  switch (type) {
    case "none":
      return { type: "none" };
    case "basic":
      return { type: "basic", username: "", password: "" };
    case "bearer":
      return { type: "bearer", token: "" };
    case "apiKey":
      return { type: "apiKey", key: "", value: "", in: "header" };
  }
}

/** Editor language for a raw body's content type. */
export function rawLanguage(contentType: string): CodeLanguage {
  const type = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (type === "text/html") return "html";
  if (type.endsWith("/xml") || type.endsWith("+xml")) return "xml";
  if (type.endsWith("/json") || type.endsWith("+json")) return "json";
  return "text";
}
