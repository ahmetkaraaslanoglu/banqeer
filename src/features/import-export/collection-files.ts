import { useCollectionsStore } from "@/features/collections/store";
import { useTreeState } from "@/features/collections/tree-state";

import { fileName, useImportExportState } from "./import-export-state";

/**
 * Collection file actions with their result messages (the collections store
 * shows errors itself).
 */
export const collectionFiles = {
  /** Native open dialog, then import as a new collection (expanded). */
  async importFile(): Promise<void> {
    const notice = useImportExportState.getState();
    notice.setCollectionsNotice(null);
    const imported = await useCollectionsStore.getState().importCollection();
    if (!imported) return;
    useTreeState.getState().expand(imported.id);
    notice.setCollectionsNotice({ message: `Imported ${imported.name}.` });
  },

  /** Native save dialog, then export (after the user confirmed the warning). */
  async exportFile(collectionId: string): Promise<void> {
    const notice = useImportExportState.getState();
    notice.setCollectionsNotice(null);
    const path = await useCollectionsStore.getState().exportCollection(collectionId);
    if (path) notice.setCollectionsNotice({ message: `Exported to ${fileName(path)}.` });
  },
};
