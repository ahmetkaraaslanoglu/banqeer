import { z } from "zod";

import { invokeCommand } from "../client";
import {
  HistoryEntrySchema,
  HistoryEntrySummaryListSchema,
  type HistoryEntry,
  type HistoryEntrySummary,
} from "../schemas/history";

export type ListHistoryArgs = {
  /** Page size, 1–200. */
  limit: number;
  /** Id of the last entry of the previous page; `null` for the first page. */
  before: string | null;
};

/** `history_list`: newest first, cursor paging. */
export function listHistory(args: ListHistoryArgs): Promise<HistoryEntrySummary[]> {
  return invokeCommand("history_list", { ...args }, HistoryEntrySummaryListSchema);
}

/** `history_get`: one full entry (for replay or "open in new tab"). */
export function getHistoryEntry(id: string): Promise<HistoryEntry> {
  return invokeCommand("history_get", { id }, HistoryEntrySchema);
}

/** `history_delete`: delete one entry. */
export async function deleteHistoryEntry(id: string): Promise<void> {
  await invokeCommand("history_delete", { id }, z.null());
}

/** `history_clear`: delete every entry. */
export async function clearHistory(): Promise<void> {
  await invokeCommand("history_clear", undefined, z.null());
}
