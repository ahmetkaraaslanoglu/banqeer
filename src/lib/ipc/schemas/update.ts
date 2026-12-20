import { z } from "zod";

import "../zod-config";

/** `update_check` output (ADR-0022). Rust: `src-tauri/src/update.rs`. */
export const UpdateInfoSchema = z.strictObject({
  currentVersion: z.string(),
  latestVersion: z.string(),
  available: z.boolean(),
});
export type UpdateInfo = z.infer<typeof UpdateInfoSchema>;

/** Update check settings (ADR-0022). Rust: `models/settings.rs`. */
export const UpdateSettingsSchema = z.strictObject({
  /** `null` until the user has been asked. */
  autoCheck: z.boolean().nullable(),
  lastCheckedAt: z.string().nullable(),
  lastNotifiedVersion: z.string().nullable(),
});
export type UpdateSettings = z.infer<typeof UpdateSettingsSchema>;
