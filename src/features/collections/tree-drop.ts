import type { CollectionTree, FolderNode, MoveItemInput } from "@/lib/ipc/schemas/collection";

/** A request or folder being dragged. */
export type DragItem = {
  kind: "folder" | "request";
  id: string;
  name: string;
  collectionId: string;
  /** The folder it is in; `null` at the top of its collection. */
  parentFolderId: string | null;
};

/** The row under the pointer. */
export type DropTarget =
  | { kind: "collection"; collectionId: string }
  | { kind: "folder"; id: string; collectionId: string; parentFolderId: string | null }
  | { kind: "request"; id: string; collectionId: string; parentFolderId: string | null };

export type DropZone = "before" | "after" | "into";

/** A drop that changes something: the `item_move` input and the rows to expand. */
export type DropPlan = { input: MoveItemInput; expand: string[] };

/**
 * Where on `target` a drop lands, from the pointer's height in the row
 * (`fraction`, 0 = top, 1 = bottom).
 */
export function dropZone(
  target: DropTarget["kind"],
  dragged: DragItem["kind"],
  fraction: number,
): DropZone {
  if (target === "collection") return "into";
  if (target === "request") return fraction < 0.5 ? "before" : "after";
  // A folder row: its edges reorder folders; for a request they mean "into".
  if (dragged === "folder" && fraction < 0.25) return "before";
  if (dragged === "folder" && fraction > 0.75) return "after";
  return "into";
}

type Parent = { folders: FolderNode[]; requests: { id: string }[] };

function findParent(
  trees: readonly CollectionTree[],
  collectionId: string,
  folderId: string | null,
): Parent | null {
  const collection = trees.find((entry) => entry.id === collectionId);
  if (!collection) return null;
  if (folderId === null) return collection;
  const search = (folders: FolderNode[]): FolderNode | null => {
    for (const folder of folders) {
      if (folder.id === folderId) return folder;
      const found = search(folder.folders);
      if (found) return found;
    }
    return null;
  };
  return search(collection.folders);
}

/** Whether `folderId` is `ancestorId` or inside it. */
function isWithin(trees: readonly CollectionTree[], ancestorId: string, folderId: string): boolean {
  const contains = (folder: FolderNode): boolean =>
    folder.id === folderId || folder.folders.some(contains);
  for (const collection of trees) {
    const find = (folders: FolderNode[]): FolderNode | null => {
      for (const folder of folders) {
        if (folder.id === ancestorId) return folder;
        const found = find(folder.folders);
        if (found) return found;
      }
      return null;
    };
    const ancestor = find(collection.folders);
    if (ancestor) return contains(ancestor);
  }
  return false;
}

/**
 * The `item_move` for dropping `dragged` at `zone` of `target`, or `null`
 * when the drop is not allowed (a folder into itself or its subtree) or
 * changes nothing. `index` is the position in the target list of the moved
 * kind, counted without the moved item.
 */
export function planDrop(
  trees: readonly CollectionTree[],
  dragged: DragItem,
  target: DropTarget,
  zone: DropZone,
): DropPlan | null {
  // The parent the item goes into, and the sibling it goes next to (if any).
  let collectionId: string;
  let folderId: string | null;
  let sibling: { id: string; after: boolean } | null = null;

  if (target.kind === "collection") {
    collectionId = target.collectionId;
    folderId = null;
  } else if (zone === "into") {
    // Only folders take "into" (dropZone never gives it for requests).
    collectionId = target.collectionId;
    folderId = target.kind === "folder" ? target.id : target.parentFolderId;
  } else {
    collectionId = target.collectionId;
    folderId = target.parentFolderId;
    // Only a sibling of the same kind orders the item; otherwise it goes last.
    if (target.kind === dragged.kind) sibling = { id: target.id, after: zone === "after" };
  }

  if (dragged.kind === "folder") {
    if (target.kind !== "collection" && target.id === dragged.id && sibling === null) return null;
    if (folderId !== null && isWithin(trees, dragged.id, folderId)) return null;
  }

  const parent = findParent(trees, collectionId, folderId);
  if (!parent) return null;
  const list = (dragged.kind === "folder" ? parent.folders : parent.requests).map(
    (entry) => entry.id,
  );
  const sameParent = dragged.collectionId === collectionId && dragged.parentFolderId === folderId;
  const without = list.filter((id) => id !== dragged.id);

  let index = without.length;
  if (sibling) {
    if (sibling.id === dragged.id) return null;
    const at = without.indexOf(sibling.id);
    if (at === -1) return null;
    index = at + (sibling.after ? 1 : 0);
  }
  if (sameParent && list.indexOf(dragged.id) === index) return null;

  return {
    input: {
      kind: dragged.kind,
      id: dragged.id,
      targetCollectionId: collectionId,
      targetFolderId: folderId,
      index,
    },
    expand: [collectionId, ...(folderId ? [folderId] : [])],
  };
}
