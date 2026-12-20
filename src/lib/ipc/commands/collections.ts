import { z } from "zod";

import { invokeCommand } from "../client";
import {
  CollectionSchema,
  CollectionTreeListSchema,
  CollectionTreeSchema,
  FolderNodeSchema,
  FolderSchema,
  SavedRequestSchema,
  type Collection,
  type CollectionTree,
  type Folder,
  type FolderNode,
  type MoveItemInput,
  type SavedRequest,
  type SaveRequestInput,
} from "../schemas/collection";

/** `collection_list`: every collection with its full tree. */
export function listCollections(): Promise<CollectionTree[]> {
  return invokeCommand("collection_list", undefined, CollectionTreeListSchema);
}

/** `collection_create`: a new collection, placed last. */
export function createCollection(
  name: string,
  description: string | null = null,
): Promise<Collection> {
  return invokeCommand("collection_create", { name, description }, CollectionSchema);
}

/** `collection_update`: rename; `description: null` clears it. */
export function updateCollection(
  id: string,
  name: string,
  description: string | null = null,
): Promise<Collection> {
  return invokeCommand("collection_update", { id, name, description }, CollectionSchema);
}

/** `collection_delete`: delete a collection with its contents. */
export async function deleteCollection(id: string): Promise<void> {
  await invokeCommand("collection_delete", { id }, z.null());
}

/** `collection_duplicate`: deep copy, placed after the original. */
export function duplicateCollection(id: string): Promise<CollectionTree> {
  return invokeCommand("collection_duplicate", { id }, CollectionTreeSchema);
}

/** `folder_create`: a new folder, placed last among its sibling folders. */
export function createFolder(
  collectionId: string,
  parentFolderId: string | null,
  name: string,
): Promise<Folder> {
  return invokeCommand("folder_create", { collectionId, parentFolderId, name }, FolderSchema);
}

/** `folder_update`: rename a folder. */
export function updateFolder(id: string, name: string): Promise<Folder> {
  return invokeCommand("folder_update", { id, name }, FolderSchema);
}

/** `folder_set_description`: replace a folder's description (`null` clears it). */
export function setFolderDescription(id: string, description: string | null): Promise<Folder> {
  return invokeCommand("folder_set_description", { id, description }, FolderSchema);
}

/** `folder_delete`: delete a folder with its contents. */
export async function deleteFolder(id: string): Promise<void> {
  await invokeCommand("folder_delete", { id }, z.null());
}

/** `folder_duplicate`: deep copy, placed after the original. */
export function duplicateFolder(id: string): Promise<FolderNode> {
  return invokeCommand("folder_duplicate", { id }, FolderNodeSchema);
}

/** `request_get`: one saved request with its draft. */
export function getSavedRequest(id: string): Promise<SavedRequest> {
  return invokeCommand("request_get", { id }, SavedRequestSchema);
}

/** `request_save`: create (`id: null`) or update; never moves the request. */
export function saveRequest(input: SaveRequestInput): Promise<SavedRequest> {
  return invokeCommand("request_save", { input }, SavedRequestSchema);
}

/** `request_delete`: delete a saved request. */
export async function deleteSavedRequest(id: string): Promise<void> {
  await invokeCommand("request_delete", { id }, z.null());
}

/** `request_duplicate`: copy, placed after the original. */
export function duplicateRequest(id: string): Promise<SavedRequest> {
  return invokeCommand("request_duplicate", { id }, SavedRequestSchema);
}

/** `item_move`: move a folder or request. */
export async function moveItem(input: MoveItemInput): Promise<void> {
  await invokeCommand("item_move", { input }, z.null());
}

/** `collection_export`: write a collection to a banqeer collection file. */
export async function exportCollection(collectionId: string, filePath: string): Promise<void> {
  await invokeCommand("collection_export", { collectionId, filePath }, z.null());
}

/** `collection_import`: read a banqeer collection file into a new collection. */
export function importCollection(filePath: string): Promise<CollectionTree> {
  return invokeCommand("collection_import", { filePath }, CollectionTreeSchema);
}
