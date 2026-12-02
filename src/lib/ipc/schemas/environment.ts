import { z } from "zod";

import "../zod-config";

/**
 * Environment types (`ipc-contracts.md#shared-types`). Rust counterpart:
 * `src-tauri/src/models/environment.rs`. Values can be secrets (ADR-0008):
 * never log them.
 */

/** One variable; `id` is `null` until it has been saved. */
export const EnvironmentVariableSchema = z.strictObject({
  id: z.string().nullable(),
  key: z.string(),
  value: z.string(),
  /** Masked in the UI; does not change resolution. */
  isSecret: z.boolean(),
  enabled: z.boolean(),
});
export type EnvironmentVariable = z.infer<typeof EnvironmentVariableSchema>;

/** An environment with its variables; `id` is `null` until it has been saved. */
export const EnvironmentSchema = z.strictObject({
  id: z.string().nullable(),
  name: z.string(),
  /** Ignored by `environment_save`; changed only by `environment_set_active`. */
  isActive: z.boolean(),
  variables: z.array(EnvironmentVariableSchema),
});
export type Environment = z.infer<typeof EnvironmentSchema>;

/** A stored environment always has an id. */
export const StoredEnvironmentSchema = EnvironmentSchema.extend({ id: z.string() });
export type StoredEnvironment = z.infer<typeof StoredEnvironmentSchema>;

export const EnvironmentListSchema = z.array(StoredEnvironmentSchema);
