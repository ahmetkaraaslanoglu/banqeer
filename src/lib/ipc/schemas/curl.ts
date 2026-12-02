import { z } from "zod";

import "../zod-config";
import { RequestDraftSchema } from "./request";

/**
 * `curl_import` output (`ipc-contracts.md#import-and-export`). Rust
 * counterpart: `src-tauri/src/models/curl.rs`. The draft can hold secrets
 * (ADR-0008): never log it.
 */
export const CurlImportSchema = z.strictObject({
  draft: RequestDraftSchema,
  /** Ignored or unsupported options, by name only. */
  warnings: z.array(z.string()),
});
export type CurlImport = z.infer<typeof CurlImportSchema>;
