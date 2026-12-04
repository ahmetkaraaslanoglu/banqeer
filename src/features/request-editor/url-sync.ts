import type { KeyValue, RequestDraft } from "@/lib/ipc/schemas/request";

/**
 * Params ↔ URL text. `draft.url` holds no query string; `params` are the
 * source of truth and Rust appends the active ones (`http/build.rs`).
 * Values are raw: nothing here decodes; Rust keeps valid `%XX` and encodes
 * the rest.
 */

/** Rust's `active_rows`: enabled, and a key or a value. */
export function isActiveRow(row: KeyValue): boolean {
  return row.enabled && !(row.key === "" && row.value === "");
}

function escapePart(text: string, isKey: boolean): string {
  const escaped = text.replaceAll("&", "%26").replaceAll("#", "%23");
  return isKey ? escaped.replaceAll("=", "%3D") : escaped;
}

function splitFragment(text: string): [string, string] {
  const index = text.indexOf("#");
  return index === -1 ? [text, ""] : [text.slice(0, index), text.slice(index)];
}

/** The text the URL field shows for a draft. */
export function formatUrl(draft: Pick<RequestDraft, "url" | "params">): string {
  const [base, fragment] = splitFragment(draft.url);
  const pairs = draft.params
    .filter(isActiveRow)
    .map((row) =>
      row.value === ""
        ? escapePart(row.key, true)
        : `${escapePart(row.key, true)}=${escapePart(row.value, false)}`,
    );
  if (pairs.length === 0) return draft.url;
  return `${base}${base.includes("?") ? "&" : "?"}${pairs.join("&")}${fragment}`;
}

/** Splits URL text into the base URL (with its fragment) and query rows. */
export function parseUrl(text: string): { url: string; query: KeyValue[] } {
  const [beforeFragment, fragment] = splitFragment(text);
  const index = beforeFragment.indexOf("?");
  if (index === -1) return { url: text, query: [] };
  const query = beforeFragment
    .slice(index + 1)
    .split("&")
    .filter((part) => part !== "")
    .map((part) => {
      const eq = part.indexOf("=");
      return eq === -1
        ? { key: part, value: "", enabled: true }
        : { key: part.slice(0, eq), value: part.slice(eq + 1), enabled: true };
    });
  return { url: beforeFragment.slice(0, index) + fragment, query };
}

/**
 * Puts parsed rows into the active rows' places; inactive rows (disabled
 * or empty) stay where they are, extra parsed rows are appended, surplus
 * active rows are dropped.
 */
export function mergeParams(existing: KeyValue[], parsed: KeyValue[]): KeyValue[] {
  const result: KeyValue[] = [];
  let next = 0;
  for (const row of existing) {
    if (!isActiveRow(row)) {
      result.push(row);
    } else if (next < parsed.length) {
      result.push(parsed[next] as KeyValue);
      next += 1;
    }
  }
  return [...result, ...parsed.slice(next)];
}

/** The draft fields after the user typed `text` in the URL field. */
export function applyUrlText(
  draft: Pick<RequestDraft, "url" | "params">,
  text: string,
): { url: string; params: KeyValue[] } {
  const { url, query } = parseUrl(text);
  return { url, params: mergeParams(draft.params, query) };
}

/** Whether `text` describes the same URL and active params as the draft. */
export function urlTextMatches(draft: Pick<RequestDraft, "url" | "params">, text: string): boolean {
  const next = applyUrlText(draft, text);
  return formatUrl(next) === formatUrl(draft);
}
