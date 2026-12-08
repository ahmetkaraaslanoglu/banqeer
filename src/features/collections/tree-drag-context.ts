import { createContext, useContext, type PointerEvent } from "react";

import type { DragItem, DropTarget, DropZone } from "./tree-drop";

/** Where the drop indicator is drawn: a row (by `targetKey`) and its zone. */
export type DropIndicator = { key: string; zone: DropZone };

export type TreeDragApi = {
  /** Call from a draggable row's `onPointerDown`. */
  start: (item: DragItem, event: PointerEvent<HTMLElement>) => void;
  indicator: DropIndicator | null;
  /** The id of the item being dragged, while dragging. */
  draggingId: string | null;
};

export const TreeDragContext = createContext<TreeDragApi | null>(null);

export function useTreeDrag(): TreeDragApi | null {
  return useContext(TreeDragContext);
}

/** A stable key for a drop target row. */
export function targetKey(target: DropTarget): string {
  return target.kind === "collection"
    ? `collection:${target.collectionId}`
    : `${target.kind}:${target.id}`;
}

/** Hovering a closed folder or collection this long while dragging opens it. */
export const HOVER_EXPAND_MS = 600;
