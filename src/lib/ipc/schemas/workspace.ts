import { z } from "zod";

import "../zod-config";

/**
 * Local workspaces (ADR-0021, `ipc-contracts.md#workspaces`). Rust
 * counterpart: `src-tauri/src/models/workspace.rs`.
 */
export const WorkspaceSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  /** The original workspace; can't be deleted. */
  isDefault: z.boolean(),
  createdAt: z.string(),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;

export const WorkspaceListSchema = z.strictObject({
  activeId: z.string(),
  workspaces: z.array(WorkspaceSchema),
});
export type WorkspaceList = z.infer<typeof WorkspaceListSchema>;
