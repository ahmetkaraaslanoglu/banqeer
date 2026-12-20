import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { create } from "zustand";

import * as ipc from "@/lib/ipc/commands/collections";
import { IpcError, type AppError } from "@/lib/ipc/errors";
import type {
  Collection,
  CollectionTree,
  Folder,
  FolderNode,
  MoveItemInput,
  SavedRequest,
  SaveRequestInput,
} from "@/lib/ipc/schemas/collection";

export type CollectionsStatus = "idle" | "loading" | "ready" | "error";

export type CollectionsState = {
  collections: CollectionTree[];
  status: CollectionsStatus;
  saving: boolean;
  error: AppError | null;
  /** Loads every collection tree from Rust. */
  load: () => Promise<void>;
  // Every mutation reloads the tree afterwards and returns the result, or
  // `null` / `false` on failure.
  createCollection: (name: string, description?: string | null) => Promise<Collection | null>;
  updateCollection: (
    id: string,
    name: string,
    description?: string | null,
  ) => Promise<Collection | null>;
  deleteCollection: (id: string) => Promise<boolean>;
  duplicateCollection: (id: string) => Promise<CollectionTree | null>;
  createFolder: (
    collectionId: string,
    parentFolderId: string | null,
    name: string,
  ) => Promise<Folder | null>;
  updateFolder: (id: string, name: string) => Promise<Folder | null>;
  /** Replaces a folder's markdown description (`null` clears it). */
  setFolderDescription: (id: string, description: string | null) => Promise<Folder | null>;
  deleteFolder: (id: string) => Promise<boolean>;
  duplicateFolder: (id: string) => Promise<FolderNode | null>;
  saveRequest: (input: SaveRequestInput) => Promise<SavedRequest | null>;
  /** Renames a saved request, keeping its stored draft (not a tab's edits). */
  renameRequest: (id: string, name: string) => Promise<SavedRequest | null>;
  deleteRequest: (id: string) => Promise<boolean>;
  duplicateRequest: (id: string) => Promise<SavedRequest | null>;
  moveItem: (input: MoveItemInput) => Promise<boolean>;
  /**
   * Asks where to save collection `id` and writes it as a banqeer collection
   * file; returns the path, or `null` when cancelled or failed (`error` set).
   * The UI warns that auth values are included before calling it.
   */
  exportCollection: (id: string) => Promise<string | null>;
  /**
   * Asks for a banqeer collection file and imports it as a new collection;
   * `null` when cancelled or failed (`error` set).
   */
  importCollection: () => Promise<CollectionTree | null>;
};

const COLLECTION_FILE_FILTERS = [{ name: "banqeer collection", extensions: ["json"] }];
const MAX_FILE_STEM = 100;

/**
 * A file name for an exported collection: characters not allowed in file
 * names replaced by `-`, at most 100 characters, plus `.banqeer.json`.
 */
export function collectionFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[/\\:*?"<>|\u0000-\u001f\u007f]/g, "-").trim();
  const stem = Array.from(cleaned).slice(0, MAX_FILE_STEM).join("").trim();
  return `${stem || "collection"}.banqeer.json`;
}

function toAppError(error: unknown): AppError {
  return error instanceof IpcError
    ? error.appError
    : { code: "internal", message: "Unexpected error." };
}

// Failures keep the current tree and record the error; a change that was
// stored still returns its result even if the reload after it fails. Trees are small, so
// reloading after each change is simple and always consistent.
export const useCollectionsStore = create<CollectionsState>()((set, get) => {
  async function mutate<T>(run: () => Promise<T>): Promise<T | null> {
    set({ saving: true, error: null });
    let result: T;
    try {
      result = await run();
    } catch (error: unknown) {
      set({ saving: false, error: toAppError(error) });
      return null;
    }
    // The change is stored; a failed reload only leaves the tree stale.
    try {
      const collections = await ipc.listCollections();
      set({ collections, status: "ready", saving: false });
    } catch (error: unknown) {
      set({ saving: false, error: toAppError(error) });
    }
    return result;
  }

  async function succeeds(run: () => Promise<void>): Promise<boolean> {
    return (
      (await mutate(async () => {
        await run();
        return true;
      })) ?? false
    );
  }

  return {
    collections: [],
    status: "idle",
    saving: false,
    error: null,

    load: async () => {
      set({ status: "loading", error: null });
      try {
        const collections = await ipc.listCollections();
        set({ collections, status: "ready" });
      } catch (error: unknown) {
        set({ status: "error", error: toAppError(error) });
      }
    },

    createCollection: (name, description = null) =>
      mutate(() => ipc.createCollection(name, description)),
    updateCollection: (id, name, description = null) =>
      mutate(() => ipc.updateCollection(id, name, description)),
    deleteCollection: (id) => succeeds(() => ipc.deleteCollection(id)),
    duplicateCollection: (id) => mutate(() => ipc.duplicateCollection(id)),
    createFolder: (collectionId, parentFolderId, name) =>
      mutate(() => ipc.createFolder(collectionId, parentFolderId, name)),
    updateFolder: (id, name) => mutate(() => ipc.updateFolder(id, name)),
    setFolderDescription: (id, description) =>
      mutate(() => ipc.setFolderDescription(id, description)),
    deleteFolder: (id) => succeeds(() => ipc.deleteFolder(id)),
    duplicateFolder: (id) => mutate(() => ipc.duplicateFolder(id)),
    saveRequest: (input) => mutate(() => ipc.saveRequest(input)),
    renameRequest: (id, name) =>
      mutate(async () => {
        const stored = await ipc.getSavedRequest(id);
        return ipc.saveRequest({
          id,
          collectionId: stored.collectionId,
          folderId: stored.folderId,
          name,
          draft: stored.draft,
        });
      }),
    deleteRequest: (id) => succeeds(() => ipc.deleteSavedRequest(id)),
    duplicateRequest: (id) => mutate(() => ipc.duplicateRequest(id)),
    moveItem: (input) => succeeds(() => ipc.moveItem(input)),

    exportCollection: async (id) => {
      const name = get().collections.find((collection) => collection.id === id)?.name ?? "";
      let path: string | null;
      try {
        path = await saveDialog({
          defaultPath: collectionFileName(name),
          filters: COLLECTION_FILE_FILTERS,
        });
      } catch (error: unknown) {
        set({ error: toAppError(error) });
        return null;
      }
      if (path === null) return null;
      set({ error: null });
      try {
        await ipc.exportCollection(id, path);
        return path;
      } catch (error: unknown) {
        set({ error: toAppError(error) });
        return null;
      }
    },

    importCollection: async () => {
      let path: string | null;
      try {
        path = await openDialog({
          multiple: false,
          directory: false,
          filters: COLLECTION_FILE_FILTERS,
        });
      } catch (error: unknown) {
        set({ error: toAppError(error) });
        return null;
      }
      if (path === null) return null;
      const selected = path;
      return mutate(() => ipc.importCollection(selected));
    },
  };
});
