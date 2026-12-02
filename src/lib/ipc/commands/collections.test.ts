import { beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyDraft } from "../schemas/request";
import {
  createCollection,
  createFolder,
  deleteCollection,
  deleteFolder,
  deleteSavedRequest,
  duplicateCollection,
  duplicateFolder,
  duplicateRequest,
  exportCollection,
  getSavedRequest,
  importCollection,
  listCollections,
  moveItem,
  saveRequest,
  updateCollection,
  updateFolder,
} from "./collections";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const stamp = "2026-12-02T10:00:00.000Z";
const collection = {
  id: "c1",
  name: "C",
  description: null,
  sortOrder: 0,
  createdAt: stamp,
  updatedAt: stamp,
};
const tree = { ...collection, folders: [], requests: [] };
const folder = {
  id: "f1",
  collectionId: "c1",
  parentFolderId: null,
  name: "F",
  sortOrder: 0,
  createdAt: stamp,
  updatedAt: stamp,
};
const node = { ...folder, folders: [], requests: [] };
const saved = {
  id: "r1",
  collectionId: "c1",
  folderId: null,
  name: "R",
  sortOrder: 0,
  draft: createEmptyDraft(),
  createdAt: stamp,
  updatedAt: stamp,
};

describe("collection commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("call their commands with the contract argument names", async () => {
    const cases: [() => Promise<unknown>, string, unknown, unknown][] = [
      [() => listCollections(), "collection_list", undefined, [tree]],
      [
        () => createCollection("C"),
        "collection_create",
        { name: "C", description: null },
        collection,
      ],
      [
        () => updateCollection("c1", "C", "d"),
        "collection_update",
        { id: "c1", name: "C", description: "d" },
        { ...collection, description: "d" },
      ],
      [() => deleteCollection("c1"), "collection_delete", { id: "c1" }, null],
      [() => duplicateCollection("c1"), "collection_duplicate", { id: "c1" }, tree],
      [
        () => createFolder("c1", null, "F"),
        "folder_create",
        { collectionId: "c1", parentFolderId: null, name: "F" },
        folder,
      ],
      [() => updateFolder("f1", "F"), "folder_update", { id: "f1", name: "F" }, folder],
      [() => deleteFolder("f1"), "folder_delete", { id: "f1" }, null],
      [() => duplicateFolder("f1"), "folder_duplicate", { id: "f1" }, node],
      [() => getSavedRequest("r1"), "request_get", { id: "r1" }, saved],
      [() => deleteSavedRequest("r1"), "request_delete", { id: "r1" }, null],
      [() => duplicateRequest("r1"), "request_duplicate", { id: "r1" }, saved],
      [
        () => exportCollection("c1", "/tmp/c.banqeer.json"),
        "collection_export",
        { collectionId: "c1", filePath: "/tmp/c.banqeer.json" },
        null,
      ],
      [
        () => importCollection("/tmp/c.banqeer.json"),
        "collection_import",
        { filePath: "/tmp/c.banqeer.json" },
        tree,
      ],
    ];
    for (const [call, name, args, result] of cases) {
      invokeMock.mockReset();
      invokeMock.mockResolvedValue(result);
      await expect(call()).resolves.toEqual(result ?? undefined);
      expect(invokeMock).toHaveBeenCalledWith(name, args);
    }
  });

  it("wraps request_save and item_move inputs", async () => {
    const input = {
      id: null,
      collectionId: "c1",
      folderId: null,
      name: "R",
      draft: createEmptyDraft(),
    };
    invokeMock.mockResolvedValue(saved);
    await saveRequest(input);
    expect(invokeMock).toHaveBeenCalledWith("request_save", { input });

    const move = {
      kind: "folder" as const,
      id: "f1",
      targetCollectionId: "c1",
      targetFolderId: null,
      index: 0,
    };
    invokeMock.mockResolvedValue(null);
    await moveItem(move);
    expect(invokeMock).toHaveBeenLastCalledWith("item_move", { input: move });
  });

  it("rejects a malformed tree", async () => {
    invokeMock.mockResolvedValue([{ ...tree, folders: [{ ...node, extra: 1 }] }]);
    await expect(listCollections()).rejects.toMatchObject({ code: "internal" });
  });
});
