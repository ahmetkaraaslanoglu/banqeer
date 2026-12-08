import { z } from "zod";

import { invokeCommand } from "../client";
import { SavedBodySchema, type SavedBody } from "../schemas/response";

/**
 * `response_save_body`: copy the full body of an execution to `filePath`
 * (from the native save dialog). `not_found` means the temporary body is
 * gone and the request must be sent again.
 */
export function saveResponseBody(executionId: string, filePath: string): Promise<SavedBody> {
  return invokeCommand("response_save_body", { executionId, filePath }, SavedBodySchema);
}

/** `response_reveal_saved_file`: show the saved copy in the file manager. */
export async function revealSavedFile(executionId: string): Promise<void> {
  await invokeCommand("response_reveal_saved_file", { executionId }, z.null());
}
