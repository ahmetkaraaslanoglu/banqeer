import { beforeEach, describe, expect, it, vi } from "vitest";

import { exportPostman, importPostman } from "./postman";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const tree = {
  id: "c1",
  name: "Store",
  description: null,
  sortOrder: 0,
  createdAt: "2026-12-12T10:00:00.000Z",
  updatedAt: "2026-12-12T10:00:00.000Z",
  folders: [],
  requests: [],
};

describe("postman commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("imports a file and returns the collection with warnings", async () => {
    invokeMock.mockResolvedValueOnce({ collection: tree, warnings: ["2 scripts"] });
    const result = await importPostman("/tmp/a.postman_collection.json");
    expect(invokeMock).toHaveBeenCalledWith("postman_import", {
      filePath: "/tmp/a.postman_collection.json",
    });
    expect(result.collection.name).toBe("Store");
    expect(result.warnings).toEqual(["2 scripts"]);
  });

  it("rejects a malformed import result", async () => {
    invokeMock.mockResolvedValueOnce({ collection: tree });
    await expect(importPostman("/tmp/a.json")).rejects.toThrow();
  });

  it("exports a collection", async () => {
    invokeMock.mockResolvedValueOnce(null);
    await exportPostman("c1", "/tmp/a.json");
    expect(invokeMock).toHaveBeenCalledWith("postman_export", {
      collectionId: "c1",
      filePath: "/tmp/a.json",
    });
  });
});
