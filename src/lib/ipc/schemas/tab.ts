import { z } from "zod";

import "../zod-config";
import { RequestDraftSchema } from "./request";

/**
 * Tab session type (`ipc-contracts.md#shared-types`). Rust counterpart:
 * `src-tauri/src/models/tab.rs`. Drafts can hold secrets (ADR-0008): never
 * log them.
 */
export const TabStateSchema = z.strictObject({
  id: z.string(),
  /** Linked saved request; `null` for scratch tabs. */
  requestId: z.string().nullable(),
  title: z.string(),
  /** Unsaved draft; `null` for a clean linked tab. */
  draft: RequestDraftSchema.nullable(),
  /** Ignored by `tabs_save`: the array order is the position. */
  position: z.number().int(),
  isActive: z.boolean(),
});
export type TabState = z.infer<typeof TabStateSchema>;

export const TabStateListSchema = z.array(TabStateSchema);
