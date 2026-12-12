import { z } from "zod";

import "../zod-config";
import { CollectionTreeSchema } from "./collection";

/**
 * `postman_import` output (`ipc-contracts.md#import-and-export`, ADR-0018).
 * Rust counterpart: `src-tauri/src/models/postman.rs`.
 */
export const PostmanImportSchema = z.strictObject({
  collection: CollectionTreeSchema,
  /** What was skipped ("3 scripts"), never quoting the file. */
  warnings: z.array(z.string()),
});
export type PostmanImport = z.infer<typeof PostmanImportSchema>;
