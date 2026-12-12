import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCollectionsStore } from "@/features/collections/store";
import { useTreeState } from "@/features/collections/tree-state";
import { IpcError } from "@/lib/ipc/errors";
import { useToastStore } from "@/lib/toast";

import { importDetail, postmanFileName, postmanFiles } from "./postman-files";

const dialog = vi.hoisted(() => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => dialog);
const ipc = vi.hoisted(() => ({ importPostman: vi.fn(), exportPostman: vi.fn() }));
vi.mock("@/lib/ipc/commands/postman", () => ipc);
vi.mock("@/lib/ipc/commands/collections", () => ({}));

const load = vi.fn(() => Promise.resolve());
const tree = {
  id: "c9",
  name: "Store",
  description: null,
  sortOrder: 0,
  createdAt: "2026-12-12T10:00:00.000Z",
  updatedAt: "2026-12-12T10:00:00.000Z",
  folders: [],
  requests: [],
};

function lastToast() {
  return useToastStore.getState().toasts.at(-1);
}

describe("postman files", () => {
  beforeEach(() => {
    for (const mock of [dialog.open, dialog.save, ipc.importPostman, ipc.exportPostman, load]) {
      mock.mockReset();
    }
    useToastStore.setState({ toasts: [] });
    useTreeState.setState({ expanded: new Set() });
    useCollectionsStore.setState({ collections: [tree], load });
  });

  it("names files like Postman does and lists what was skipped", () => {
    expect(postmanFileName("Store API")).toBe("Store API.postman_collection.json");
    expect(importDetail("Store", [])).toBe("Store");
    expect(importDetail("Store", ["2 scripts", "1 description"])).toBe(
      "Store. Skipped: 2 scripts, 1 description.",
    );
  });

  it("imports, reloads, expands, and notifies", async () => {
    dialog.open.mockResolvedValueOnce("/tmp/s.json");
    ipc.importPostman.mockResolvedValueOnce({ collection: tree, warnings: ["2 scripts"] });
    await postmanFiles.importFile();
    expect(ipc.importPostman).toHaveBeenCalledWith("/tmp/s.json");
    expect(load).toHaveBeenCalled();
    expect(useTreeState.getState().expanded.has("c9")).toBe(true);
    expect(lastToast()).toMatchObject({
      kind: "success",
      title: "Imported from Postman",
      detail: "Store. Skipped: 2 scripts.",
    });
  });

  it("does nothing when the dialog is cancelled", async () => {
    dialog.open.mockResolvedValueOnce(null);
    await postmanFiles.importFile();
    dialog.save.mockResolvedValueOnce(null);
    await postmanFiles.exportFile("c9");
    expect(ipc.importPostman).not.toHaveBeenCalled();
    expect(ipc.exportPostman).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it("reports an import error", async () => {
    dialog.open.mockResolvedValueOnce("/tmp/x.json");
    ipc.importPostman.mockRejectedValueOnce(
      new IpcError({ code: "parse", message: "The file is not a Postman collection." }),
    );
    await postmanFiles.importFile();
    expect(lastToast()).toMatchObject({
      kind: "error",
      title: "Couldn't import the Postman collection",
      detail: "The file is not a Postman collection.",
    });
  });

  it("exports with a Postman file name and notifies", async () => {
    dialog.save.mockResolvedValueOnce("/tmp/Store.postman_collection.json");
    ipc.exportPostman.mockResolvedValueOnce(undefined);
    await postmanFiles.exportFile("c9");
    expect(dialog.save).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: "Store.postman_collection.json" }),
    );
    expect(ipc.exportPostman).toHaveBeenCalledWith("c9", "/tmp/Store.postman_collection.json");
    expect(lastToast()).toMatchObject({
      kind: "success",
      title: "Exported for Postman",
      detail: "Store.postman_collection.json",
    });
  });
});
