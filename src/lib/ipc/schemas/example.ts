import { z } from "zod";

import "../zod-config";
import { ResponseHeaderSchema } from "./http";

/**
 * A saved example response (ADR-0020, `ipc-contracts.md#examples`). Rust
 * counterpart: `src-tauri/src/models/example.rs`. Bodies can hold personal
 * data from a real response: never log them.
 */
export const RequestExampleSchema = z.strictObject({
  id: z.string(),
  requestId: z.string(),
  name: z.string(),
  statusCode: z.number().int(),
  statusText: z.string().nullable(),
  headers: z.array(ResponseHeaderSchema),
  contentType: z.string().nullable(),
  body: z.string(),
  sortOrder: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type RequestExample = z.infer<typeof RequestExampleSchema>;

export const RequestExampleListSchema = z.array(RequestExampleSchema);

/** Input of `example_create`. */
export type ExampleInput = {
  requestId: string;
  name: string;
  statusCode: number;
  statusText: string | null;
  headers: { key: string; value: string }[];
  contentType: string | null;
  body: string;
};

/** Largest example body, like Rust's `MAX_EXAMPLE_BODY_BYTES`. */
export const MAX_EXAMPLE_BODY_BYTES = 1024 * 1024;
