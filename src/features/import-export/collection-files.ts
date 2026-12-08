import { useCollectionsStore } from "@/features/collections/store";
import { useTreeState } from "@/features/collections/tree-state";

import { toast } from "@/lib/toast";

import { fileName } from "./import-export-state";

/**
 * Collection file actions with their result notifications (failures come
 * from the collections store error, shown as a notification too).
 */
export const collectionFiles = {
  /** Native open dialog, then import as a new collection (expanded). */
  async importFile(): Promise<void> {
    const imported = await useCollectionsStore.getState().importCollection();
    if (!imported) return;
    useTreeState.getState().expand(imported.id);
    toast.success("Collection imported", imported.name);
  },

  /** Native save dialog, then export (after the user confirmed the warning). */
  async exportFile(collectionId: string): Promise<void> {
    const path = await useCollectionsStore.getState().exportCollection(collectionId);
    if (path) toast.success("Collection exported", fileName(path));
  },
};
