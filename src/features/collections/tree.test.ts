import { describe, expect, it } from "vitest";

import type { CollectionTree, FolderNode } from "@/lib/ipc/schemas/collection";

import { lastIndex } from "./item-actions";
import { locationKey, locations } from "./tree";

const stamp = "2026-12-04T10:00:00.000Z";

function folder(id: string, folders: FolderNode[] = []): FolderNode {
  return {
    id,
    collectionId: "c1",
    parentFolderId: null,
    name: id,
    sortOrder: 0,
    createdAt: stamp,
    updatedAt: stamp,
    folders,
    requests: [],
  };
}

function collection(id: string, folders: FolderNode[]): CollectionTree {
  return {
    id,
    name: id,
    description: null,
    sortOrder: 0,
    createdAt: stamp,
    updatedAt: stamp,
    folders,
    requests: [],
  };
}

describe("locations", () => {
  const trees = [
    collection("c1", [folder("a", [folder("a1")]), folder("b")]),
    collection("c2", []),
  ];

  it("lists collections and folders in tree order with depth", () => {
    expect(locations(trees).map((entry) => [entry.label, entry.depth])).toEqual([
      ["c1", 0],
      ["a", 1],
      ["a1", 2],
      ["b", 1],
      ["c2", 0],
    ]);
  });

  it("leaves out a folder and its subtree", () => {
    expect(locations(trees, "a").map((entry) => entry.label)).toEqual(["c1", "b", "c2"]);
  });

  it("builds keys", () => {
    expect(locationKey({ collectionId: "c1", folderId: null })).toBe("c1/");
    expect(locationKey({ collectionId: "c1", folderId: "a" })).toBe("c1/a");
  });
});

describe("lastIndex", () => {
  const trees = [
    {
      ...collection("c1", [folder("a", [folder("a1")]), folder("b")]),
      requests: [{ id: "r1", name: "r1", method: "GET" as const, sortOrder: 0 }],
    },
  ];

  it("is the length of the target list of that kind", () => {
    expect(lastIndex(trees, "folder", "c1", null)).toBe(2);
    expect(lastIndex(trees, "request", "c1", null)).toBe(1);
    expect(lastIndex(trees, "folder", "c1", "a")).toBe(1);
    expect(lastIndex(trees, "request", "c1", "a1")).toBe(0);
    expect(lastIndex(trees, "folder", "missing", null)).toBe(0);
  });
});
