import { describe, expect, it } from "vitest";

import type { CollectionTree, FolderNode } from "@/lib/ipc/schemas/collection";

import { dropZone, planDrop, type DragItem } from "./tree-drop";

const stamp = "2026-12-07T00:00:00.000Z";

function folder(
  id: string,
  collectionId: string,
  parentFolderId: string | null,
  extra: Partial<FolderNode> = {},
): FolderNode {
  return {
    id,
    collectionId,
    parentFolderId,
    name: id,
    sortOrder: 0,
    createdAt: stamp,
    updatedAt: stamp,
    folders: [],
    requests: [],
    ...extra,
  };
}

function request(id: string) {
  return { id, name: id, method: "GET" as const, sortOrder: 0 };
}

// c1: folders f1 (with f2 inside, which holds r3), f3; requests r1, r2.
// c2: empty.
const trees: CollectionTree[] = [
  {
    id: "c1",
    name: "C1",
    description: null,
    sortOrder: 0,
    createdAt: stamp,
    updatedAt: stamp,
    folders: [
      folder("f1", "c1", null, {
        folders: [folder("f2", "c1", "f1", { requests: [request("r3")] })],
      }),
      folder("f3", "c1", null),
    ],
    requests: [request("r1"), request("r2")],
  },
  {
    id: "c2",
    name: "C2",
    description: null,
    sortOrder: 1,
    createdAt: stamp,
    updatedAt: stamp,
    folders: [],
    requests: [],
  },
];

const r1: DragItem = {
  kind: "request",
  id: "r1",
  name: "r1",
  collectionId: "c1",
  parentFolderId: null,
};
const r2: DragItem = { ...r1, id: "r2", name: "r2" };
const r3: DragItem = { ...r1, id: "r3", name: "r3", parentFolderId: "f2" };
const f1: DragItem = {
  kind: "folder",
  id: "f1",
  name: "f1",
  collectionId: "c1",
  parentFolderId: null,
};
const f3: DragItem = { ...f1, id: "f3", name: "f3" };

const onRequest = (id: string, parentFolderId: string | null = null) =>
  ({ kind: "request", id, collectionId: "c1", parentFolderId }) as const;
const onFolder = (id: string, parentFolderId: string | null) =>
  ({ kind: "folder", id, collectionId: "c1", parentFolderId }) as const;

describe("dropZone", () => {
  it("splits request rows in halves and folder rows in quarters for folders", () => {
    expect(dropZone("request", "request", 0.2)).toBe("before");
    expect(dropZone("request", "folder", 0.8)).toBe("after");
    expect(dropZone("folder", "folder", 0.1)).toBe("before");
    expect(dropZone("folder", "folder", 0.5)).toBe("into");
    expect(dropZone("folder", "folder", 0.9)).toBe("after");
    // For a request, a folder row is always "into".
    expect(dropZone("folder", "request", 0.1)).toBe("into");
    expect(dropZone("collection", "folder", 0.1)).toBe("into");
  });
});

describe("planDrop", () => {
  it("reorders within the same list, down and up", () => {
    // r1 after r2 → index 1 (counted without r1).
    expect(planDrop(trees, r1, onRequest("r2"), "after")?.input).toEqual({
      kind: "request",
      id: "r1",
      targetCollectionId: "c1",
      targetFolderId: null,
      index: 1,
    });
    // r2 before r1 → index 0.
    expect(planDrop(trees, r2, onRequest("r1"), "before")?.input.index).toBe(0);
  });

  it("refuses drops that change nothing", () => {
    expect(planDrop(trees, r1, onRequest("r2"), "before")).toBeNull();
    expect(planDrop(trees, r2, onRequest("r1"), "after")).toBeNull();
    expect(planDrop(trees, r1, onRequest("r1"), "after")).toBeNull();
    // Already last in its collection.
    expect(planDrop(trees, r2, { kind: "collection", collectionId: "c1" }, "into")).toBeNull();
  });

  it("moves into a folder or another collection, last, and expands the target", () => {
    expect(planDrop(trees, r1, onFolder("f2", "f1"), "into")).toEqual({
      input: {
        kind: "request",
        id: "r1",
        targetCollectionId: "c1",
        targetFolderId: "f2",
        index: 1,
      },
      expand: ["c1", "f2"],
    });
    expect(planDrop(trees, r3, { kind: "collection", collectionId: "c2" }, "into")).toEqual({
      input: {
        kind: "request",
        id: "r3",
        targetCollectionId: "c2",
        targetFolderId: null,
        index: 0,
      },
      expand: ["c2"],
    });
  });

  it("places a request next to a request in another folder", () => {
    expect(planDrop(trees, r1, onRequest("r3", "f2"), "before")?.input).toMatchObject({
      targetFolderId: "f2",
      index: 0,
    });
  });

  it("orders folders among folders; a folder on a request row goes last among folders", () => {
    expect(planDrop(trees, f3, onFolder("f1", null), "before")?.input).toMatchObject({
      kind: "folder",
      id: "f3",
      targetFolderId: null,
      index: 0,
    });
    expect(planDrop(trees, f1, onRequest("r1"), "before")?.input).toMatchObject({
      targetFolderId: null,
      index: 1,
    });
  });

  it("refuses a folder into itself or its subtree", () => {
    expect(planDrop(trees, f1, onFolder("f1", null), "into")).toBeNull();
    expect(planDrop(trees, f1, onFolder("f2", "f1"), "into")).toBeNull();
    expect(planDrop(trees, f1, onRequest("r3", "f2"), "after")).toBeNull();
    // Into a sibling folder is fine.
    expect(planDrop(trees, f1, onFolder("f3", null), "into")?.input).toMatchObject({
      targetFolderId: "f3",
      index: 0,
    });
  });
});
