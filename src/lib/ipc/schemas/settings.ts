import { z } from "zod";

import "../zod-config";

/** `HttpSettings`: global HTTP settings (ADR-0006). */
export const HttpSettingsSchema = z.strictObject({
  /** Total request timeout in milliseconds; `0` means no limit. */
  timeoutMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  followRedirects: z.boolean(),
  verifyTls: z.boolean(),
});
export type HttpSettings = z.infer<typeof HttpSettingsSchema>;
