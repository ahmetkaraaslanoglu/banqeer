import { beforeEach, describe, expect, it, vi } from "vitest";

import { IpcError } from "@/lib/ipc/errors";
import type { CollectionTree } from "@/lib/ipc/schemas/collection";

import { collectionFileName, useCollectionsStore } from "./store";

const dialog = vi.hoisted(() => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => dialog);

const ipc = vi.hoisted(() => ({
  listCollections: vi.fn(),
  exportCollection: vi.fn(),
  importCollection: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/collections", () => ipc);

const stamp = "2026-12-02T10:00:00.000Z";

function tree(id: string, name = id): CollectionTree {
  return {
    id,
    name,
    description: null,
    sortOrder: 0,
    createdAt: stamp,
    updatedAt: stamp,
    folders: [],
    requests: [],
  };
}

const ioError = new IpcError({ code: "io", message: "The collection file could not be saved." });
const parseError = new IpcError({
  code: "parse",
  message: "The file is not a banqeer collection.",
});
const filters = [{ name: "banqeer collection", extensions: ["json"] }];

function state() {
  return useCollectionsStore.getState();
}

describe("collectionFileName", () => {
  it("makes a safe file name", () => {
    expect(collectionFileName("My API")).toBe("My API.banqeer.json");
    expect(collectionFileName('a/b\\c:d*e?f"g<h>i|j')).toBe("a-b-c-d-e-f-g-h-i-j.banqeer.json");
    expect(collectionFileName("tab\there\n")).toBe("tab-here-.banqeer.json");
    expect(collectionFileName("   ")).toBe("collection.banqeer.json");
    expect(collectionFileName("x".repeat(150))).toBe(`${"x".repeat(100)}.banqeer.json`);
    expect(collectionFileName("ü".repeat(120))).toBe(`${"ü".repeat(100)}.banqeer.json`);
  });
});

describe("collection files", () => {
  beforeEach(() => {
    for (const mock of [...Object.values(ipc), ...Object.values(dialog)]) mock.mockReset();
    useCollectionsStore.setState({
      collections: [tree("c1", "My API")],
      status: "ready",
      saving: false,
      error: null,
    });
  });

  it("export: a cancelled dialog does nothing", async () => {
    dialog.save.mockResolvedValue(null);
    await expect(state().exportCollection("c1")).resolves.toBeNull();
    expect(dialog.save).toHaveBeenCalledWith({
      defaultPath: "My API.banqeer.json",
      filters,
    });
    expect(ipc.exportCollection).not.toHaveBeenCalled();
    expect(state().error).toBeNull();
  });

  it("export: writes to the chosen path and returns it", async () => {
    dialog.save.mockResolvedValue("/Users/me/api.banqeer.json");
    ipc.exportCollection.mockResolvedValue(undefined);
    await expect(state().exportCollection("c1")).resolves.toBe("/Users/me/api.banqeer.json");
    expect(ipc.exportCollection).toHaveBeenCalledWith("c1", "/Users/me/api.banqeer.json");
    expect(ipc.listCollections).not.toHaveBeenCalled();
  });

  it("export: a failure sets the error", async () => {
    dialog.save.mockResolvedValue("/Users/me/api.banqeer.json");
    ipc.exportCollection.mockRejectedValue(ioError);
    await expect(state().exportCollection("c1")).resolves.toBeNull();
    expect(state().error?.code).toBe("io");
  });

  it("import: a cancelled dialog does nothing", async () => {
    dialog.open.mockResolvedValue(null);
    await expect(state().importCollection()).resolves.toBeNull();
    expect(dialog.open).toHaveBeenCalledWith({ multiple: false, directory: false, filters });
    expect(ipc.importCollection).not.toHaveBeenCalled();
  });

  it("import: imports the chosen file and reloads the tree", async () => {
    const imported = tree("c2", "Imported");
    dialog.open.mockResolvedValue("/Users/me/api.banqeer.json");
    ipc.importCollection.mockResolvedValue(imported);
    ipc.listCollections.mockResolvedValue([tree("c1", "My API"), imported]);

    await expect(state().importCollection()).resolves.toEqual(imported);
    expect(ipc.importCollection).toHaveBeenCalledWith("/Users/me/api.banqeer.json");
    expect(state().collections.map((collection) => collection.id)).toEqual(["c1", "c2"]);
    expect(state().saving).toBe(false);
  });

  it("import: a bad file sets the error and keeps the tree", async () => {
    dialog.open.mockResolvedValue("/Users/me/notes.json");
    ipc.importCollection.mockRejectedValue(parseError);

    await expect(state().importCollection()).resolves.toBeNull();
    expect(state().error?.code).toBe("parse");
    expect(state().collections).toHaveLength(1);
    expect(ipc.listCollections).not.toHaveBeenCalled();
  });
});
