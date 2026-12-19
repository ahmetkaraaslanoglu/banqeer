import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCollectionsStore } from "@/features/collections/store";
import { useTreeState } from "@/features/collections/tree-state";
import { useEnvironmentsStore } from "@/features/environments/store";
import { IpcError } from "@/lib/ipc/errors";
import { useToastStore } from "@/lib/toast";

import { openApiFileName, openApiFiles } from "./openapi-files";

const dialog = vi.hoisted(() => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => dialog);
const ipc = vi.hoisted(() => ({ importOpenApi: vi.fn(), exportOpenApi: vi.fn() }));
vi.mock("@/lib/ipc/commands/openapi", () => ipc);
vi.mock("@/lib/ipc/commands/collections", () => ({}));
vi.mock("@/lib/ipc/commands/environments", () => ({}));

const loadCollections = vi.fn(() => Promise.resolve());
const loadEnvironments = vi.fn(() => Promise.resolve());
const tree = {
  id: "c9",
  name: "Pet Store",
  description: null,
  sortOrder: 0,
  createdAt: "2026-12-12T10:00:00.000Z",
  updatedAt: "2026-12-12T10:00:00.000Z",
  folders: [],
  requests: [],
};
const environment = {
  id: "e1",
  groupId: null,
  name: "Pet Store",
  isActive: false,
  variables: [],
};

function lastToast() {
  return useToastStore.getState().toasts.at(-1);
}

describe("openapi files", () => {
  beforeEach(() => {
    for (const mock of [
      dialog.open,
      dialog.save,
      ipc.importOpenApi,
      ipc.exportOpenApi,
      loadCollections,
      loadEnvironments,
    ]) {
      mock.mockReset();
    }
    useToastStore.setState({ toasts: [] });
    useTreeState.setState({ expanded: new Set() });
    useCollectionsStore.setState({ collections: [tree], load: loadCollections });
    useEnvironmentsStore.setState({ load: loadEnvironments });
  });

  it("names the file after the collection", () => {
    expect(openApiFileName("Pet Store")).toBe("Pet Store.openapi.yaml");
  });

  it("imports, reloads collections and environments, and notifies", async () => {
    dialog.open.mockResolvedValueOnce("/tmp/api.yaml");
    ipc.importOpenApi.mockResolvedValueOnce({
      collection: tree,
      environment,
      warnings: ["1 callback"],
    });
    await openApiFiles.importFile();
    expect(loadCollections).toHaveBeenCalled();
    expect(loadEnvironments).toHaveBeenCalled();
    expect(useTreeState.getState().expanded.has("c9")).toBe(true);
    expect(lastToast()).toMatchObject({
      kind: "success",
      title: "Imported from OpenAPI",
      detail: 'Pet Store, with the environment "Pet Store". Skipped: 1 callback.',
    });
  });

  it("reports an import error and ignores a cancelled dialog", async () => {
    dialog.open.mockResolvedValueOnce(null);
    await openApiFiles.importFile();
    expect(ipc.importOpenApi).not.toHaveBeenCalled();

    dialog.open.mockResolvedValueOnce("/tmp/old.yaml");
    ipc.importOpenApi.mockRejectedValueOnce(
      new IpcError({ code: "parse", message: "Swagger 2.0 files are not supported." }),
    );
    await openApiFiles.importFile();
    expect(lastToast()).toMatchObject({
      kind: "error",
      title: "Couldn't import the OpenAPI file",
      detail: "Swagger 2.0 files are not supported.",
    });
  });

  it("exports and lists what could not be written", async () => {
    dialog.save.mockResolvedValueOnce("/tmp/Pet Store.openapi.yaml");
    ipc.exportOpenApi.mockResolvedValueOnce({
      warnings: ["1 request with the same method and path (kept the first)"],
    });
    await openApiFiles.exportFile("c9");
    expect(dialog.save).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: "Pet Store.openapi.yaml" }),
    );
    expect(lastToast()).toMatchObject({
      kind: "success",
      title: "Exported as OpenAPI",
      detail:
        "Pet Store.openapi.yaml. Skipped: 1 request with the same method and path (kept the first).",
    });
  });
});
