import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";

import { collectionFileName, useCollectionsStore } from "@/features/collections/store";
import { useTreeState } from "@/features/collections/tree-state";
import { exportPostman, importPostman } from "@/lib/ipc/commands/postman";
import { IpcError } from "@/lib/ipc/errors";
import { toast } from "@/lib/toast";

import { fileName } from "./import-export-state";

const POSTMAN_FILTERS = [{ name: "Postman collection", extensions: ["json"] }];

/** The message of a failed command, for a notification. */
export function failureMessage(error: unknown): string {
  return error instanceof IpcError ? error.appError.message : "Unexpected error.";
}

/** `Store API.postman_collection.json`, the name Postman itself uses. */
export function postmanFileName(name: string): string {
  return collectionFileName(name).replace(/\.banqeer\.json$/, ".postman_collection.json");
}

/** The import result as one detail line. */
export function importDetail(name: string, warnings: readonly string[]): string {
  return withSkipped(name, warnings);
}

/** `text`, then the skipped items when there are any. */
export function withSkipped(text: string, warnings: readonly string[]): string {
  return warnings.length === 0 ? text : `${text}. Skipped: ${warnings.join(", ")}.`;
}

/**
 * Postman file actions for Settings → Import & export (ADR-0018), with their
 * notifications.
 */
export const postmanFiles = {
  /** Native open dialog, then import as a new collection (expanded). */
  async importFile(): Promise<void> {
    let path: string | null;
    try {
      path = await openDialog({ multiple: false, directory: false, filters: POSTMAN_FILTERS });
    } catch (error: unknown) {
      toast.error("Couldn't import the Postman collection", failureMessage(error));
      return;
    }
    if (path === null) return;
    try {
      const imported = await importPostman(path);
      await useCollectionsStore.getState().load();
      useTreeState.getState().expand(imported.collection.id);
      toast.success(
        "Imported from Postman",
        importDetail(imported.collection.name, imported.warnings),
      );
    } catch (error: unknown) {
      toast.error("Couldn't import the Postman collection", failureMessage(error));
    }
  },

  /** Native save dialog, then export collection `collectionId`. */
  async exportFile(collectionId: string): Promise<void> {
    const name =
      useCollectionsStore.getState().collections.find((entry) => entry.id === collectionId)?.name ??
      "";
    let path: string | null;
    try {
      path = await saveDialog({ defaultPath: postmanFileName(name), filters: POSTMAN_FILTERS });
    } catch (error: unknown) {
      toast.error("Couldn't export the Postman collection", failureMessage(error));
      return;
    }
    if (path === null) return;
    try {
      await exportPostman(collectionId, path);
      toast.success("Exported for Postman", fileName(path));
    } catch (error: unknown) {
      toast.error("Couldn't export the Postman collection", failureMessage(error));
    }
  },
};
