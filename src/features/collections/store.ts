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
  deleteFolder: (id: string) => Promise<boolean>;
  duplicateFolder: (id: string) => Promise<FolderNode | null>;
  saveRequest: (input: SaveRequestInput) => Promise<SavedRequest | null>;
  deleteRequest: (id: string) => Promise<boolean>;
  duplicateRequest: (id: string) => Promise<SavedRequest | null>;
  moveItem: (input: MoveItemInput) => Promise<boolean>;
};

function toAppError(error: unknown): AppError {
  return error instanceof IpcError
    ? error.appError
    : { code: "internal", message: "Unexpected error." };
}

// Failures keep the current tree and record the error; a change that was
// stored still returns its result even if the reload after it fails. Trees are small, so
// reloading after each change is simple and always consistent.
export const useCollectionsStore = create<CollectionsState>()((set) => {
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
    deleteFolder: (id) => succeeds(() => ipc.deleteFolder(id)),
    duplicateFolder: (id) => mutate(() => ipc.duplicateFolder(id)),
    saveRequest: (input) => mutate(() => ipc.saveRequest(input)),
    deleteRequest: (id) => succeeds(() => ipc.deleteSavedRequest(id)),
    duplicateRequest: (id) => mutate(() => ipc.duplicateRequest(id)),
    moveItem: (input) => succeeds(() => ipc.moveItem(input)),
  };
});
