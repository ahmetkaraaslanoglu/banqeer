import { beforeEach, describe, expect, it, vi } from "vitest";

import { createExample, deleteExample, listExamples, renameExample } from "./examples";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const stored = {
  id: "x1",
  requestId: "r1",
  name: "200 OK",
  statusCode: 200,
  statusText: "OK",
  headers: [],
  contentType: null,
  body: "",
  sortOrder: 0,
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
};

describe("example commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("calls the commands with contract names", async () => {
    invokeMock.mockResolvedValueOnce([stored]);
    expect(await listExamples("r1")).toEqual([stored]);
    expect(invokeMock).toHaveBeenLastCalledWith("example_list", { requestId: "r1" });

    const input = {
      requestId: "r1",
      name: "200 OK",
      statusCode: 200,
      statusText: "OK",
      headers: [],
      contentType: null,
      body: "",
    };
    invokeMock.mockResolvedValueOnce(stored);
    await createExample(input);
    expect(invokeMock).toHaveBeenLastCalledWith("example_create", { input });

    invokeMock.mockResolvedValueOnce({ ...stored, name: "Found" });
    expect((await renameExample("x1", "Found")).name).toBe("Found");
    expect(invokeMock).toHaveBeenLastCalledWith("example_rename", { id: "x1", name: "Found" });

    invokeMock.mockResolvedValueOnce(null);
    await deleteExample("x1");
    expect(invokeMock).toHaveBeenLastCalledWith("example_delete", { id: "x1" });
  });

  it("rejects a malformed example", async () => {
    invokeMock.mockResolvedValueOnce([{ ...stored, statusCode: "200" }]);
    await expect(listExamples("r1")).rejects.toThrow();
  });
});
