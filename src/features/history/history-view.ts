import type { HistoryEntrySummary } from "@/lib/ipc/schemas/history";

/** Entries of one local day, newest first. */
export type HistoryDay = { key: string; label: string; entries: HistoryEntrySummary[] };

function dayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${String(date.getFullYear())}-${month}-${day}`;
}

/** "Today", "Yesterday", or a date such as "Dec 3, 2026" (local time). */
export function dayLabel(date: Date, now: Date): string {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(date) === dayKey(now)) return "Today";
  if (dayKey(date) === dayKey(yesterday)) return "Yesterday";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** Groups entries (already newest first) by local day. */
export function groupByDay(
  entries: readonly HistoryEntrySummary[],
  now: Date = new Date(),
): HistoryDay[] {
  const days: HistoryDay[] = [];
  for (const entry of entries) {
    const date = new Date(entry.createdAt);
    const key = dayKey(date);
    const last = days.at(-1);
    if (last?.key === key) last.entries.push(entry);
    else days.push({ key, label: dayLabel(date, now), entries: [entry] });
  }
  return days;
}

/** Case-insensitive match on the URL or the method; an empty query keeps all. */
export function filterEntries(
  entries: readonly HistoryEntrySummary[],
  query: string,
): HistoryEntrySummary[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [...entries];
  return entries.filter(
    (entry) =>
      entry.url.toLowerCase().includes(needle) || entry.method.toLowerCase().includes(needle),
  );
}

/** Local time as HH:MM. */
export function timeLabel(createdAt: string): string {
  const date = new Date(createdAt);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** Local date and time, e.g. "Dec 3, 2026, 14:05". */
export function dateTimeLabel(createdAt: string): string {
  const date = new Date(createdAt);
  const day = date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return `${day}, ${timeLabel(createdAt)}`;
}

/**
 * A tab title for a history entry: host and path without the query or
 * scheme ("api.example.com/users"); `fallback` for an empty URL.
 */
export function titleFromUrl(url: string, fallback: string): string {
  const trimmed = url.trim();
  if (trimmed === "") return fallback;
  const withoutQuery = trimmed.split(/[?#]/, 1)[0] ?? trimmed;
  const withoutScheme = withoutQuery.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
  return withoutScheme.replace(/\/+$/, "") || trimmed;
}

/** The URL as listed: without the `http(s)://` scheme, which every row repeats. */
export function displayUrl(url: string): string {
  return url.trim().replace(/^https?:\/\//i, "");
}
