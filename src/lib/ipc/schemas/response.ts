import { z } from "zod";

import "../zod-config";

/**
 * `response_save_body` output (`ipc-contracts.md#response-files`). Rust
 * counterpart: `src-tauri/src/models/response.rs`.
 */
export const SavedBodySchema = z.strictObject({
  savedPath: z.string(),
  bytesWritten: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});
export type SavedBody = z.infer<typeof SavedBodySchema>;
