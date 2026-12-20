import { z } from "zod";

import "../zod-config";

/**
 * Request draft types (`ipc-contracts.md#shared-types`). Rust counterpart:
 * `src-tauri/src/models/request.rs`. Drafts can contain secrets (ADR-0008):
 * never log them.
 */

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
export const HttpMethodSchema = z.enum(HTTP_METHODS);
export type HttpMethod = z.infer<typeof HttpMethodSchema>;

/** One editable row (query parameter, header, form field). */
export const KeyValueSchema = z.strictObject({
  key: z.string(),
  value: z.string(),
  enabled: z.boolean(),
});
export type KeyValue = z.infer<typeof KeyValueSchema>;

/** One `multipart/form-data` part, tagged by `kind`. */
export const MultipartPartSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("text"),
    key: z.string(),
    value: z.string(),
    enabled: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("file"),
    key: z.string(),
    filePath: z.string(),
    enabled: z.boolean(),
  }),
]);
export type MultipartPart = z.infer<typeof MultipartPartSchema>;

/** Request body, tagged by `type`. */
export const RequestBodySchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("none") }),
  z.strictObject({ type: z.literal("json"), text: z.string() }),
  z.strictObject({ type: z.literal("raw"), text: z.string(), contentType: z.string() }),
  z.strictObject({ type: z.literal("formUrlEncoded"), fields: z.array(KeyValueSchema) }),
  z.strictObject({ type: z.literal("multipart"), parts: z.array(MultipartPartSchema) }),
  /** `filePath` is `null` until the user picks a file. */
  z.strictObject({ type: z.literal("binary"), filePath: z.string().nullable() }),
]);
export type RequestBody = z.infer<typeof RequestBodySchema>;

/** Request-level authentication, tagged by `type` (ADR-0006). */
export const AuthSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("none") }),
  z.strictObject({ type: z.literal("basic"), username: z.string(), password: z.string() }),
  z.strictObject({ type: z.literal("bearer"), token: z.string() }),
  z.strictObject({
    type: z.literal("apiKey"),
    key: z.string(),
    value: z.string(),
    in: z.enum(["header", "query"]),
  }),
]);
export type Auth = z.infer<typeof AuthSchema>;

/** The editable request. `url` excludes the query string; `params` is the source of truth. */
export const RequestDraftSchema = z.strictObject({
  method: HttpMethodSchema,
  url: z.string(),
  params: z.array(KeyValueSchema),
  headers: z.array(KeyValueSchema),
  body: RequestBodySchema,
  auth: AuthSchema,
  /**
   * Markdown documentation (ADR-0020); never sent. Absent when there is none
   * (Rust leaves it out of the JSON).
   */
  description: z.string().optional(),
});
export type RequestDraft = z.infer<typeof RequestDraftSchema>;

/** A new, empty draft; equal to `RequestDraft::default()` in Rust. */
export function createEmptyDraft(): RequestDraft {
  return {
    method: "GET",
    url: "",
    params: [],
    headers: [],
    body: { type: "none" },
    auth: { type: "none" },
  };
}
