import { beforeEach, describe, expect, it, vi } from "vitest";

import { exportOpenApi, importOpenApi } from "./openapi";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const stamp = "2026-12-12T10:00:00.000Z";
const tree = {
  id: "c1",
  name: "Pet Store",
  description: null,
  sortOrder: 0,
  createdAt: stamp,
  updatedAt: stamp,
  folders: [],
  requests: [],
};
const environment = {
  id: "e1",
  groupId: null,
  name: "Pet Store",
  isActive: false,
  variables: [
    { id: "v1", key: "baseUrl", value: "https://api.example.com", isSecret: false, enabled: true },
  ],
};

describe("openapi commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("imports a file into a collection and an environment", async () => {
    invokeMock.mockResolvedValueOnce({ collection: tree, environment, warnings: [] });
    const result = await importOpenApi("/tmp/api.yaml");
    expect(invokeMock).toHaveBeenCalledWith("openapi_import", { filePath: "/tmp/api.yaml" });
    expect(result.environment?.name).toBe("Pet Store");
  });

  it("accepts an import without an environment", async () => {
    invokeMock.mockResolvedValueOnce({
      collection: tree,
      environment: null,
      warnings: ["the environment could not be created"],
    });
    expect((await importOpenApi("/tmp/api.yaml")).environment).toBeNull();
  });

  it("exports and returns warnings", async () => {
    invokeMock.mockResolvedValueOnce({ warnings: ["1 request with the same method and path"] });
    const result = await exportOpenApi("c1", "/tmp/api.yaml");
    expect(invokeMock).toHaveBeenCalledWith("openapi_export", {
      collectionId: "c1",
      filePath: "/tmp/api.yaml",
    });
    expect(result.warnings).toHaveLength(1);
  });
});
