import { beforeEach, describe, expect, it, vi } from "vitest";

import { IpcError } from "@/lib/ipc/errors";
import type { HistoryEntrySummary } from "@/lib/ipc/schemas/history";

import { PAGE_SIZE, useHistoryStore } from "./store";

const ipc = vi.hoisted(() => ({
  listHistory: vi.fn(),
  getHistoryEntry: vi.fn(),
  deleteHistoryEntry: vi.fn(),
  clearHistory: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/history", () => ipc);

function entry(index: number): HistoryEntrySummary {
  return {
    id: `h${String(index).padStart(4, "0")}`,
    method: "GET",
    url: `https://x/${index}`,
    statusCode: 200,
    durationMs: 1,
    errorCode: null,
    createdAt: "2026-12-02T10:00:00.000Z",
  };
}

function page(from: number, size: number): HistoryEntrySummary[] {
  return Array.from({ length: size }, (_, offset) => entry(from - offset));
}

const dbError = new IpcError({ code: "database", message: "A database error occurred." });

function state() {
  return useHistoryStore.getState();
}

describe("history store", () => {
  beforeEach(() => {
    for (const mock of Object.values(ipc)) mock.mockReset();
    useHistoryStore.setState({
      entries: [],
      status: "idle",
      hasMore: false,
      loadingMore: false,
      error: null,
    });
  });

  it("load fetches the first page and sets hasMore", async () => {
    ipc.listHistory.mockResolvedValue(page(100, PAGE_SIZE));

    await state().load();

    expect(ipc.listHistory).toHaveBeenCalledWith({ limit: PAGE_SIZE, before: null });
    expect(state().status).toBe("ready");
    expect(state().entries).toHaveLength(PAGE_SIZE);
    expect(state().hasMore).toBe(true);
  });

  it("load with a short page has no more", async () => {
    ipc.listHistory.mockResolvedValue(page(3, 3));

    await state().load();

    expect(state().hasMore).toBe(false);
  });

  it("loadMore appends the next page using the last id", async () => {
    const first = page(100, PAGE_SIZE);
    useHistoryStore.setState({ entries: first, status: "ready", hasMore: true });
    ipc.listHistory.mockResolvedValue(page(50, 10));

    await state().loadMore();

    expect(ipc.listHistory).toHaveBeenCalledWith({ limit: PAGE_SIZE, before: first.at(-1)?.id });
    expect(state().entries).toHaveLength(PAGE_SIZE + 10);
    expect(state().hasMore).toBe(false);
    expect(state().loadingMore).toBe(false);
  });

  it("loadMore does nothing without more entries", async () => {
    useHistoryStore.setState({ entries: page(3, 3), status: "ready", hasMore: false });

    await state().loadMore();

    expect(ipc.listHistory).not.toHaveBeenCalled();
  });

  it("loadMore keeps the list on failure", async () => {
    useHistoryStore.setState({ entries: page(100, PAGE_SIZE), status: "ready", hasMore: true });
    ipc.listHistory.mockRejectedValue(dbError);

    await state().loadMore();

    expect(state().entries).toHaveLength(PAGE_SIZE);
    expect(state().error?.code).toBe("database");
    expect(state().loadingMore).toBe(false);
  });

  it("load records errors", async () => {
    ipc.listHistory.mockRejectedValue(new Error("boom"));

    await state().load();

    expect(state().status).toBe("error");
    expect(state().error?.code).toBe("internal");
  });

  it("remove deletes one entry, and keeps the list on failure", async () => {
    useHistoryStore.setState({ entries: page(3, 3), status: "ready" });
    ipc.deleteHistoryEntry.mockResolvedValueOnce(undefined).mockRejectedValueOnce(dbError);

    await expect(state().remove(entry(2).id)).resolves.toBe(true);
    expect(state().entries.map((item) => item.id)).toEqual([entry(3).id, entry(1).id]);

    await expect(state().remove(entry(1).id)).resolves.toBe(false);
    expect(state().entries).toHaveLength(2);
    expect(state().error?.code).toBe("database");
  });

  it("clear empties the list, and keeps it on failure", async () => {
    useHistoryStore.setState({ entries: page(3, 3), status: "ready", hasMore: true });
    ipc.clearHistory.mockRejectedValueOnce(dbError).mockResolvedValueOnce(undefined);

    await expect(state().clear()).resolves.toBe(false);
    expect(state().entries).toHaveLength(3);

    await expect(state().clear()).resolves.toBe(true);
    expect(state().entries).toEqual([]);
    expect(state().hasMore).toBe(false);
  });
});
