import type { CodeLanguage } from "./code-editor";

function mimeType(contentType: string | null): string {
  return (contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

/** `application/json` or any `*+json` type. */
export function isJsonContentType(contentType: string | null): boolean {
  const type = mimeType(contentType);
  return type === "application/json" || type.endsWith("+json");
}

/** Editor language for a content type (HTML is only highlighted, never rendered). */
export function languageForContentType(contentType: string | null): CodeLanguage {
  const type = mimeType(contentType);
  if (type === "text/html") return "html";
  if (type.endsWith("/xml") || type.endsWith("+xml")) return "xml";
  if (type.endsWith("/json") || type.endsWith("+json")) return "json";
  return "text";
}
