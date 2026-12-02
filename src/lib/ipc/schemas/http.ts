import { z } from "zod";

import "../zod-config";

/**
 * `http_execute` result (`ipc-contracts.md#shared-types`). Rust counterpart:
 * `src-tauri/src/models/http.rs`. Responses can contain secrets (ADR-0008):
 * never log them.
 */

/** Inline body preview: text up to 2 MiB, binary bodies are never inline. */
export const ResponseBodySchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("text"), text: z.string(), truncated: z.boolean() }),
  z.strictObject({ kind: z.literal("binary") }),
]);
export type ResponseBody = z.infer<typeof ResponseBodySchema>;

/** One response header; duplicates are separate entries, in order. */
export const ResponseHeaderSchema = z.strictObject({ key: z.string(), value: z.string() });
export type ResponseHeader = z.infer<typeof ResponseHeaderSchema>;

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

export const HttpResponseSchema = z.strictObject({
  executionId: z.string(),
  status: z.number().int().min(100).max(999),
  statusText: z.string(),
  headers: z.array(ResponseHeaderSchema),
  contentType: z.string().nullable(),
  body: ResponseBodySchema,
  /** Full decoded body size in bytes. */
  sizeBytes: count,
  durationMs: count,
  /** Names left as `{{name}}`, each once. */
  unresolvedVariables: z.array(z.string()),
  tlsVerificationDisabled: z.boolean(),
  /** `null` until history is written (task 0007) or when that write fails. */
  historyEntryId: z.string().nullable(),
});
export type HttpResponse = z.infer<typeof HttpResponseSchema>;
