import { z } from "zod";

import "../zod-config";
import { ResponseHeaderSchema } from "./http";
import { HttpMethodSchema, RequestDraftSchema } from "./request";

/**
 * History types (`ipc-contracts.md#shared-types`). Rust counterpart:
 * `src-tauri/src/models/history.rs`. Entries hold unresolved drafts and
 * response data (ADR-0008): never log them.
 */

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

const summaryShape = {
  id: z.string(),
  method: HttpMethodSchema,
  /** Unresolved URL as typed in the editor. */
  url: z.string(),
  /** `null` when the execution failed. */
  statusCode: z.number().int().min(100).max(999).nullable(),
  durationMs: count.nullable(),
  /** `AppError.code` when the execution failed. */
  errorCode: z.string().nullable(),
  createdAt: z.string(),
};

export const HistoryEntrySummarySchema = z.strictObject(summaryShape);
export type HistoryEntrySummary = z.infer<typeof HistoryEntrySummarySchema>;

export const HistoryEntrySummaryListSchema = z.array(HistoryEntrySummarySchema);

export const HistoryEntrySchema = z.strictObject({
  ...summaryShape,
  requestId: z.string().nullable(),
  environmentId: z.string().nullable(),
  /** The draft before variable resolution. */
  request: RequestDraftSchema,
  statusText: z.string().nullable(),
  sizeBytes: count.nullable(),
  responseHeaders: z.array(ResponseHeaderSchema).nullable(),
  contentType: z.string().nullable(),
  /** Text bodies only, at most 1 MiB; `null` for binary bodies and failures. */
  responseBody: z.string().nullable(),
  responseBodyTruncated: z.boolean(),
  errorMessage: z.string().nullable(),
});
export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;
