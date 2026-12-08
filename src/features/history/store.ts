import { create } from "zustand";

import { clearHistory, deleteHistoryEntry, listHistory } from "@/lib/ipc/commands/history";
import { IpcError, type AppError } from "@/lib/ipc/errors";
import type { HistoryEntrySummary } from "@/lib/ipc/schemas/history";

/** Entries per page. */
export const PAGE_SIZE = 50;

export type HistoryStatus = "idle" | "loading" | "ready" | "error";

export type HistoryState = {
  entries: HistoryEntrySummary[];
  status: HistoryStatus;
  /** True when the last page was full, so older entries may exist. */
  hasMore: boolean;
  loadingMore: boolean;
  error: AppError | null;
  /** Loads (or reloads, e.g. after a send) the newest page. */
  load: () => Promise<void>;
  /** Appends the next older page; no-op while loading or when there is no more. */
  loadMore: () => Promise<void>;
  /** Deletes one entry; returns whether it succeeded. */
  remove: (id: string) => Promise<boolean>;
  /** Deletes every entry; returns whether it succeeded. */
  clear: () => Promise<boolean>;
};

function toAppError(error: unknown): AppError {
  return error instanceof IpcError
    ? error.appError
    : { code: "internal", message: "Unexpected error." };
}

// Every failure keeps the current list and records the error.
export const useHistoryStore = create<HistoryState>()((set, get) => ({
  entries: [],
  status: "idle",
  hasMore: false,
  loadingMore: false,
  error: null,

  load: async () => {
    set({ status: "loading", error: null });
    try {
      const entries = await listHistory({ limit: PAGE_SIZE, before: null });
      set({ entries, status: "ready", hasMore: entries.length === PAGE_SIZE });
    } catch (error: unknown) {
      set({ status: "error", error: toAppError(error) });
    }
  },

  loadMore: async () => {
    const { entries, hasMore, loadingMore, status } = get();
    const last = entries.at(-1);
    if (!hasMore || loadingMore || status === "loading" || last === undefined) return;
    set({ loadingMore: true, error: null });
    try {
      const page = await listHistory({ limit: PAGE_SIZE, before: last.id });
      set((state) => ({
        entries: [...state.entries, ...page],
        hasMore: page.length === PAGE_SIZE,
        loadingMore: false,
      }));
    } catch (error: unknown) {
      set({ loadingMore: false, error: toAppError(error) });
    }
  },

  remove: async (id) => {
    set({ error: null });
    try {
      await deleteHistoryEntry(id);
      set((state) => ({ entries: state.entries.filter((entry) => entry.id !== id) }));
      return true;
    } catch (error: unknown) {
      set({ error: toAppError(error) });
      return false;
    }
  },

  clear: async () => {
    set({ error: null });
    try {
      await clearHistory();
      set({ entries: [], hasMore: false });
      return true;
    } catch (error: unknown) {
      set({ error: toAppError(error) });
      return false;
    }
  },
}));
