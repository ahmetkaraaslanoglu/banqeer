import { isJsonContentType, languageForContentType } from "@/components/editor/languages";
import type { CodeLanguage } from "@/components/editor/code-editor";
import type { HttpResponse, ResponseHeader } from "@/lib/ipc/schemas/http";

/** `text` re-indented with 2 spaces, or `null` when it is not JSON. */
export function prettyJson(text: string): string | null {
  if (text.trim() === "") return null;
  try {
    return JSON.stringify(JSON.parse(text) as unknown, null, 2);
  } catch {
    return null;
  }
}

export type BodyView = {
  /** Editor language for the shown text. */
  language: CodeLanguage;
  /** Pretty-printed JSON; `null` when there is no pretty view. */
  pretty: string | null;
};

/**
 * How a text body is shown. JSON comes from the content type, or from the
 * text when there is no content type. A truncated preview is never
 * re-indented (it is not complete JSON).
 */
export function bodyView(
  response: Pick<HttpResponse, "contentType">,
  text: string,
  truncated: boolean,
): BodyView {
  const declared = response.contentType;
  const json =
    isJsonContentType(declared) ||
    ((declared === null || declared.trim() === "") && prettyJson(text) !== null);
  if (!json) return { language: languageForContentType(declared), pretty: null };
  return { language: "json", pretty: truncated ? null : prettyJson(text) };
}

/** Headers as HTTP lines, `key: value` each, in order (for Copy). */
export function formatHeaders(headers: readonly ResponseHeader[]): string {
  return headers.map((header) => `${header.key}: ${header.value}`).join("\n");
}
