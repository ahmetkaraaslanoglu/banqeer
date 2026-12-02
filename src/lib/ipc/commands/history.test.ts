import { beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyDraft } from "../schemas/request";
import { clearHistory, deleteHistoryEntry, getHistoryEntry, listHistory } from "./history";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const summary = {
  id: "h1",
  method: "GET",
  url: "https://x",
  statusCode: 200,
  durationMs: 1,
  errorCode: null,
  createdAt: "2026-12-02T10:00:00.000Z",
};

describe("history commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("listHistory passes limit and before", async () => {
    invokeMock.mockResolvedValue([summary]);

    await expect(listHistory({ limit: 50, before: "h9" })).resolves.toEqual([summary]);
    expect(invokeMock).toHaveBeenCalledWith("history_list", { limit: 50, before: "h9" });
  });

  it("getHistoryEntry passes the id", async () => {
    const entry = {
      ...summary,
      requestId: null,
      environmentId: null,
      request: createEmptyDraft(),
      statusText: "OK",
      sizeBytes: 0,
      responseHeaders: [],
      contentType: null,
      responseBody: "",
      responseBodyTruncated: false,
      errorMessage: null,
    };
    invokeMock.mockResolvedValue(entry);

    await expect(getHistoryEntry("h1")).resolves.toEqual(entry);
    expect(invokeMock).toHaveBeenCalledWith("history_get", { id: "h1" });
  });

  it("deleteHistoryEntry and clearHistory call their commands", async () => {
    invokeMock.mockResolvedValue(null);

    await deleteHistoryEntry("h1");
    await clearHistory();
    expect(invokeMock).toHaveBeenNthCalledWith(1, "history_delete", { id: "h1" });
    expect(invokeMock).toHaveBeenNthCalledWith(2, "history_clear", undefined);
  });

  it("rejects a malformed list", async () => {
    invokeMock.mockResolvedValue([{ ...summary, method: "get" }]);

    await expect(listHistory({ limit: 1, before: null })).rejects.toMatchObject({
      code: "internal",
    });
  });
});
