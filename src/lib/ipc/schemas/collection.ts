import { z } from "zod";

import "../zod-config";
import { HttpMethodSchema, RequestDraftSchema, type RequestDraft } from "./request";

/**
 * Collection, folder, and saved request types
 * (`ipc-contracts.md#shared-types`). Rust counterpart:
 * `src-tauri/src/models/collection.rs`. Saved drafts can hold secrets
 * (ADR-0008): never log them.
 */

const sortOrder = z.number().int();

const collectionShape = {
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  sortOrder,
  createdAt: z.string(),
  updatedAt: z.string(),
};

const folderShape = {
  id: z.string(),
  collectionId: z.string(),
  /** `null` at the top level of the collection. */
  parentFolderId: z.string().nullable(),
  name: z.string(),
  /** Markdown; `null` when empty (ADR-0020). */
  description: z.string().nullable().optional(),
  sortOrder,
  createdAt: z.string(),
  updatedAt: z.string(),
};

export const CollectionSchema = z.strictObject(collectionShape);
export type Collection = z.infer<typeof CollectionSchema>;

export const FolderSchema = z.strictObject(folderShape);
export type Folder = z.infer<typeof FolderSchema>;

export const SavedRequestSchema = z.strictObject({
  id: z.string(),
  collectionId: z.string(),
  /** `null` at the collection root. */
  folderId: z.string().nullable(),
  name: z.string(),
  sortOrder,
  draft: RequestDraftSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SavedRequest = z.infer<typeof SavedRequestSchema>;

export const RequestSummarySchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  method: HttpMethodSchema,
  sortOrder,
});
export type RequestSummary = z.infer<typeof RequestSummarySchema>;

export type FolderNode = Folder & { folders: FolderNode[]; requests: RequestSummary[] };

export const FolderNodeSchema: z.ZodType<FolderNode> = z.strictObject({
  ...folderShape,
  folders: z.lazy(() => z.array(FolderNodeSchema)),
  requests: z.array(RequestSummarySchema),
});

export const CollectionTreeSchema = z.strictObject({
  ...collectionShape,
  folders: z.array(FolderNodeSchema),
  requests: z.array(RequestSummarySchema),
});
export type CollectionTree = z.infer<typeof CollectionTreeSchema>;

export const CollectionTreeListSchema = z.array(CollectionTreeSchema);

/** Input of `request_save`; `id: null` creates a new request. */
export type SaveRequestInput = {
  id: string | null;
  collectionId: string;
  folderId: string | null;
  name: string;
  draft: RequestDraft;
};

export const ITEM_KINDS = ["folder", "request"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** Input of `item_move`; `index` is a position within the moved kind's list. */
export type MoveItemInput = {
  kind: ItemKind;
  id: string;
  targetCollectionId: string;
  targetFolderId: string | null;
  index: number;
};
