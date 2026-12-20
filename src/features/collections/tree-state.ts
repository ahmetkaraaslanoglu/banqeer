import { create } from "zustand";

import type { TreeItem } from "./tree";

/** UI state of the collections sidebar (memory only). */
export type TreeState = {
  expanded: ReadonlySet<string>;
  /** The item whose name is being edited. */
  renaming: string | null;
  /** Item waiting for delete confirmation. */
  deleting: TreeItem | null;
  /** Item whose Move to dialog is open. */
  moving: TreeItem | null;
  /** Collection or folder whose description dialog is open (ADR-0020). */
  describing: TreeItem | null;
  toggle: (id: string) => void;
  expand: (...ids: string[]) => void;
  setRenaming: (id: string | null) => void;
  setDeleting: (item: TreeItem | null) => void;
  setMoving: (item: TreeItem | null) => void;
  setDescribing: (item: TreeItem | null) => void;
};

export const useTreeState = create<TreeState>()((set, get) => ({
  expanded: new Set(),
  renaming: null,
  deleting: null,
  moving: null,
  describing: null,
  toggle: (id) => {
    const expanded = new Set(get().expanded);
    if (expanded.has(id)) expanded.delete(id);
    else expanded.add(id);
    set({ expanded });
  },
  expand: (...ids) => {
    const expanded = new Set(get().expanded);
    for (const id of ids) expanded.add(id);
    set({ expanded });
  },
  setRenaming: (renaming) => {
    set({ renaming });
  },
  setDeleting: (deleting) => {
    set({ deleting });
  },
  setMoving: (moving) => {
    set({ moving });
  },
  setDescribing: (describing) => {
    set({ describing });
  },
}));

/** The Save as dialog: which tab, and what to do after a successful save. */
export type SaveAsState = {
  tabId: string | null;
  afterSave: (() => void) | null;
  open: (tabId: string, afterSave?: () => void) => void;
  close: () => void;
};

export const useSaveAs = create<SaveAsState>()((set) => ({
  tabId: null,
  afterSave: null,
  open: (tabId, afterSave) => {
    set({ tabId, afterSave: afterSave ?? null });
  },
  close: () => {
    set({ tabId: null, afterSave: null });
  },
}));
