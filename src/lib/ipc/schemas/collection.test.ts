import { describe, expect, it } from "vitest";

import { CollectionTreeSchema, FolderNodeSchema, SavedRequestSchema } from "./collection";
import { createEmptyDraft } from "./request";

const stamp = "2026-12-02T10:00:00.000Z";

function folder(id: string, parentFolderId: string | null, folders: unknown[] = []) {
  return {
    id,
    collectionId: "c1",
    parentFolderId,
    name: id,
    sortOrder: 0,
    createdAt: stamp,
    updatedAt: stamp,
    folders,
    requests: [{ id: `r-${id}`, name: "R", method: "GET", sortOrder: 0 }],
  };
}

const tree = {
  id: "c1",
  name: "C",
  description: null,
  sortOrder: 0,
  createdAt: stamp,
  updatedAt: stamp,
  folders: [folder("f1", null, [folder("f2", "f1", [folder("f3", "f2")])])],
  requests: [],
};

describe("collection schemas", () => {
  it("parses a recursive tree", () => {
    const parsed = CollectionTreeSchema.parse(tree);
    expect(parsed.folders[0]?.folders[0]?.folders[0]?.id).toBe("f3");
  });

  it("rejects unknown fields at any depth", () => {
    expect(() => CollectionTreeSchema.parse({ ...tree, extra: 1 })).toThrow();
    const deep = folder("f1", null, [{ ...folder("f2", "f1"), extra: true }]);
    expect(() => FolderNodeSchema.parse(deep)).toThrow();
  });

  it("rejects a bad method in a summary", () => {
    const bad = {
      ...folder("f1", null),
      requests: [{ id: "r", name: "R", method: "get", sortOrder: 0 }],
    };
    expect(() => FolderNodeSchema.parse(bad)).toThrow();
  });

  it("parses a saved request with its draft", () => {
    const request = {
      id: "r1",
      collectionId: "c1",
      folderId: null,
      name: "R",
      sortOrder: 2,
      draft: createEmptyDraft(),
      createdAt: stamp,
      updatedAt: stamp,
    };
    expect(SavedRequestSchema.parse(request)).toEqual(request);
    expect(() => SavedRequestSchema.parse({ ...request, draft: { url: "x" } })).toThrow();
  });
});
