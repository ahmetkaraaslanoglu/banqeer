import type { CollectionTree, FolderNode, ItemKind } from "@/lib/ipc/schemas/collection";

/** An item of the tree that menus and dialogs act on. */
export type TreeItem =
  | { kind: "collection"; id: string; name: string }
  | { kind: "folder"; id: string; name: string; collectionId: string }
  | { kind: "request"; id: string; name: string; collectionId: string };

export function itemKind(item: TreeItem): ItemKind | null {
  return item.kind === "collection" ? null : item.kind;
}

/** A place to save or move into. */
export type Location = {
  collectionId: string;
  folderId: string | null;
  label: string;
  depth: number;
};

/**
 * Every collection and folder in tree order, indented by depth. The folder
 * `excludeFolderId` and its subtree are left out (a folder cannot move into
 * itself).
 */
export function locations(collections: CollectionTree[], excludeFolderId?: string): Location[] {
  const result: Location[] = [];
  const addFolders = (collectionId: string, folders: FolderNode[], depth: number) => {
    for (const folder of folders) {
      if (folder.id === excludeFolderId) continue;
      result.push({ collectionId, folderId: folder.id, label: folder.name, depth });
      addFolders(collectionId, folder.folders, depth + 1);
    }
  };
  for (const collection of collections) {
    result.push({ collectionId: collection.id, folderId: null, label: collection.name, depth: 0 });
    addFolders(collection.id, collection.folders, 1);
  }
  return result;
}

export function locationKey(location: Pick<Location, "collectionId" | "folderId">): string {
  return `${location.collectionId}/${location.folderId ?? ""}`;
}
