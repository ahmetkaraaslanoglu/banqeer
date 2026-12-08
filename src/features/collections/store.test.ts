import { beforeEach, describe, expect, it, vi } from "vitest";

import { IpcError } from "@/lib/ipc/errors";
import type { CollectionTree } from "@/lib/ipc/schemas/collection";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";

import { useCollectionsStore } from "./store";

const ipc = vi.hoisted(() => ({
  listCollections: vi.fn(),
  createCollection: vi.fn(),
  updateCollection: vi.fn(),
  deleteCollection: vi.fn(),
  duplicateCollection: vi.fn(),
  createFolder: vi.fn(),
  updateFolder: vi.fn(),
  deleteFolder: vi.fn(),
  duplicateFolder: vi.fn(),
  getSavedRequest: vi.fn(),
  saveRequest: vi.fn(),
  deleteSavedRequest: vi.fn(),
  duplicateRequest: vi.fn(),
  moveItem: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/collections", () => ipc);

const stamp = "2026-12-02T10:00:00.000Z";

function tree(id: string): CollectionTree {
  return {
    id,
    name: id,
    description: null,
    sortOrder: 0,
    createdAt: stamp,
    updatedAt: stamp,
    folders: [],
    requests: [],
  };
}

const dbError = new IpcError({ code: "database", message: "A database error occurred." });
const notFound = new IpcError({ code: "not_found", message: "The folder was not found." });

function state() {
  return useCollectionsStore.getState();
}

describe("collections store", () => {
  beforeEach(() => {
    for (const mock of Object.values(ipc)) mock.mockReset();
    useCollectionsStore.setState({ collections: [], status: "idle", saving: false, error: null });
  });

  it("loads the trees", async () => {
    ipc.listCollections.mockResolvedValue([tree("a")]);
    await state().load();
    expect(state().status).toBe("ready");
    expect(state().collections).toEqual([tree("a")]);
  });

  it("records a load failure", async () => {
    ipc.listCollections.mockRejectedValue(dbError);
    await state().load();
    expect(state().status).toBe("error");
    expect(state().error?.code).toBe("database");
  });

  it("reloads the tree after a mutation and returns its result", async () => {
    const created = { ...tree("b"), folders: undefined, requests: undefined };
    ipc.createCollection.mockResolvedValue(created);
    ipc.listCollections.mockResolvedValue([tree("a"), tree("b")]);

    await expect(state().createCollection("b")).resolves.toEqual(created);
    expect(ipc.createCollection).toHaveBeenCalledWith("b", null);
    expect(state().collections.map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(state().saving).toBe(false);
  });

  it("returns true for void mutations and passes their arguments", async () => {
    ipc.moveItem.mockResolvedValue(undefined);
    ipc.deleteFolder.mockResolvedValue(undefined);
    ipc.listCollections.mockResolvedValue([]);
    const input = {
      kind: "request" as const,
      id: "r1",
      targetCollectionId: "a",
      targetFolderId: null,
      index: 3,
    };

    await expect(state().moveItem(input)).resolves.toBe(true);
    await expect(state().deleteFolder("f1")).resolves.toBe(true);
    expect(ipc.moveItem).toHaveBeenCalledWith(input);
    expect(ipc.deleteFolder).toHaveBeenCalledWith("f1");
    expect(ipc.listCollections).toHaveBeenCalledTimes(2);
  });

  it("keeps the tree and sets the error when a mutation fails", async () => {
    useCollectionsStore.setState({ collections: [tree("a")], status: "ready" });
    ipc.deleteFolder.mockRejectedValue(notFound);
    ipc.duplicateRequest.mockRejectedValue(notFound);

    await expect(state().deleteFolder("f1")).resolves.toBe(false);
    await expect(state().duplicateRequest("r1")).resolves.toBeNull();
    expect(state().collections).toEqual([tree("a")]);
    expect(state().error?.code).toBe("not_found");
    expect(ipc.listCollections).not.toHaveBeenCalled();
  });

  it("still returns a stored result when the reload fails", async () => {
    const folder = {
      id: "f1",
      collectionId: "a",
      parentFolderId: null,
      name: "F",
      sortOrder: 0,
      createdAt: stamp,
      updatedAt: stamp,
    };
    ipc.updateFolder.mockResolvedValue(folder);
    ipc.listCollections.mockRejectedValue(dbError);

    await expect(state().updateFolder("f1", "F")).resolves.toEqual(folder);
    expect(state().error?.code).toBe("database");
    expect(state().saving).toBe(false);
  });

  it("renames a request with its stored draft", async () => {
    const draft = { ...createEmptyDraft(), url: "https://stored" };
    const stored = {
      id: "r1",
      collectionId: "c1",
      folderId: "f1",
      name: "Old",
      sortOrder: 0,
      draft,
      createdAt: stamp,
      updatedAt: stamp,
    };
    ipc.getSavedRequest.mockResolvedValue(stored);
    ipc.saveRequest.mockResolvedValue({ ...stored, name: "New" });
    ipc.listCollections.mockResolvedValue([]);
    const result = await state().renameRequest("r1", "New");
    expect(ipc.saveRequest).toHaveBeenCalledWith({
      id: "r1",
      collectionId: "c1",
      folderId: "f1",
      name: "New",
      draft,
    });
    expect(result?.name).toBe("New");
  });
});
