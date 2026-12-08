import { useTabsStore } from "@/features/tabs/store";
import type { CollectionTree, FolderNode } from "@/lib/ipc/schemas/collection";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";

import { useCollectionsStore } from "./store";
import type { Location, TreeItem } from "./tree";
import { useTreeState } from "./tree-state";

export const NEW_COLLECTION = "New collection";
export const NEW_FOLDER = "New folder";
export const NEW_REQUEST = "New request";

/**
 * Index that places an item last. `item_move` takes a `u32` index and
 * clamps one past the end, so the target list's length is enough.
 */
export function lastIndex(
  trees: CollectionTree[],
  kind: "folder" | "request",
  collectionId: string,
  folderId: string | null,
): number {
  const findFolder = (folders: FolderNode[]): FolderNode | undefined => {
    for (const folder of folders) {
      if (folder.id === folderId) return folder;
      const found = findFolder(folder.folders);
      if (found) return found;
    }
    return undefined;
  };
  const collection = trees.find((entry) => entry.id === collectionId);
  if (!collection) return 0;
  const parent = folderId === null ? collection : findFolder(collection.folders);
  if (!parent) return 0;
  return kind === "folder" ? parent.folders.length : parent.requests.length;
}

const collections = () => useCollectionsStore.getState();
const tree = () => useTreeState.getState();

/** Sidebar actions; each reports success and leaves errors in the store. */
export const itemActions = {
  async newCollection(): Promise<boolean> {
    const created = await collections().createCollection(NEW_COLLECTION);
    if (!created) return false;
    tree().expand(created.id);
    tree().setRenaming(created.id);
    return true;
  },

  async newFolder(collectionId: string, parentFolderId: string | null): Promise<boolean> {
    const created = await collections().createFolder(collectionId, parentFolderId, NEW_FOLDER);
    if (!created) return false;
    tree().expand(collectionId, ...(parentFolderId ? [parentFolderId] : []), created.id);
    tree().setRenaming(created.id);
    return true;
  },

  async newRequest(collectionId: string, folderId: string | null): Promise<boolean> {
    const saved = await collections().saveRequest({
      id: null,
      collectionId,
      folderId,
      name: NEW_REQUEST,
      draft: createEmptyDraft(),
    });
    if (!saved) return false;
    tree().expand(collectionId, ...(folderId ? [folderId] : []));
    await useTabsStore.getState().openSavedRequest(saved.id);
    tree().setRenaming(saved.id);
    return true;
  },

  async rename(item: TreeItem, name: string): Promise<boolean> {
    const trimmed = name.trim();
    if (trimmed === "" || trimmed === item.name) return false;
    switch (item.kind) {
      case "collection": {
        const current = collections().collections.find((entry) => entry.id === item.id);
        return (
          (await collections().updateCollection(item.id, trimmed, current?.description)) !== null
        );
      }
      case "folder":
        return (await collections().updateFolder(item.id, trimmed)) !== null;
      case "request":
        return (await collections().renameRequest(item.id, trimmed)) !== null;
    }
  },

  async duplicate(item: TreeItem): Promise<boolean> {
    switch (item.kind) {
      case "collection":
        return (await collections().duplicateCollection(item.id)) !== null;
      case "folder":
        return (await collections().duplicateFolder(item.id)) !== null;
      case "request":
        return (await collections().duplicateRequest(item.id)) !== null;
    }
  },

  async remove(item: TreeItem): Promise<boolean> {
    switch (item.kind) {
      case "collection":
        return collections().deleteCollection(item.id);
      case "folder":
        return collections().deleteFolder(item.id);
      case "request":
        return collections().deleteRequest(item.id);
    }
  },

  async move(item: TreeItem, target: Pick<Location, "collectionId" | "folderId">) {
    if (item.kind === "collection") return false;
    const moved = await collections().moveItem({
      kind: item.kind,
      id: item.id,
      targetCollectionId: target.collectionId,
      targetFolderId: target.folderId,
      index: lastIndex(collections().collections, item.kind, target.collectionId, target.folderId),
    });
    if (moved) tree().expand(target.collectionId, ...(target.folderId ? [target.folderId] : []));
    return moved;
  },
};
