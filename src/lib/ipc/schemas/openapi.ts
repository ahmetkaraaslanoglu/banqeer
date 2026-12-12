import { z } from "zod";

import "../zod-config";
import { CollectionTreeSchema } from "./collection";
import { StoredEnvironmentSchema } from "./environment";

/**
 * `openapi_import` output (`ipc-contracts.md#import-and-export`, ADR-0019).
 * Rust counterpart: `src-tauri/src/models/openapi.rs`.
 */
export const OpenApiImportSchema = z.strictObject({
  collection: CollectionTreeSchema,
  /** Holds `baseUrl`; `null` if it could not be created. */
  environment: StoredEnvironmentSchema.nullable(),
  /** What was skipped ("2 callbacks"), never quoting the file. */
  warnings: z.array(z.string()),
});
export type OpenApiImport = z.infer<typeof OpenApiImportSchema>;

/** `openapi_export` output: what could not be written. */
export const OpenApiExportSchema = z.strictObject({
  warnings: z.array(z.string()),
});
export type OpenApiExport = z.infer<typeof OpenApiExportSchema>;
