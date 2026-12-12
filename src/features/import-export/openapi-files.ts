import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";

import { collectionFileName, useCollectionsStore } from "@/features/collections/store";
import { useTreeState } from "@/features/collections/tree-state";
import { useEnvironmentsStore } from "@/features/environments/store";
import { exportOpenApi, importOpenApi } from "@/lib/ipc/commands/openapi";
import { toast } from "@/lib/toast";

import { fileName } from "./import-export-state";
import { failureMessage, withSkipped } from "./postman-files";

const OPENAPI_FILTERS = [{ name: "OpenAPI", extensions: ["yaml", "yml", "json"] }];

/** `Store API.openapi.yaml`. */
export function openApiFileName(name: string): string {
  return collectionFileName(name).replace(/\.banqeer\.json$/, ".openapi.yaml");
}

/**
 * OpenAPI file actions for Settings → Import & export (ADR-0019), with their
 * notifications.
 */
export const openApiFiles = {
  /** Native open dialog, then import as a new collection plus environment. */
  async importFile(): Promise<void> {
    let path: string | null;
    try {
      path = await openDialog({ multiple: false, directory: false, filters: OPENAPI_FILTERS });
    } catch (error: unknown) {
      toast.error("Couldn't import the OpenAPI file", failureMessage(error));
      return;
    }
    if (path === null) return;
    try {
      const imported = await importOpenApi(path);
      await Promise.all([
        useCollectionsStore.getState().load(),
        useEnvironmentsStore.getState().load(),
      ]);
      useTreeState.getState().expand(imported.collection.id);
      const created = imported.environment
        ? `${imported.collection.name}, with the environment "${imported.environment.name}"`
        : imported.collection.name;
      toast.success("Imported from OpenAPI", withSkipped(created, imported.warnings));
    } catch (error: unknown) {
      toast.error("Couldn't import the OpenAPI file", failureMessage(error));
    }
  },

  /** Native save dialog, then export collection `collectionId`. */
  async exportFile(collectionId: string): Promise<void> {
    const name =
      useCollectionsStore.getState().collections.find((entry) => entry.id === collectionId)?.name ??
      "";
    let path: string | null;
    try {
      path = await saveDialog({ defaultPath: openApiFileName(name), filters: OPENAPI_FILTERS });
    } catch (error: unknown) {
      toast.error("Couldn't export the OpenAPI file", failureMessage(error));
      return;
    }
    if (path === null) return;
    try {
      const result = await exportOpenApi(collectionId, path);
      toast.success("Exported as OpenAPI", withSkipped(fileName(path), result.warnings));
    } catch (error: unknown) {
      toast.error("Couldn't export the OpenAPI file", failureMessage(error));
    }
  },
};
