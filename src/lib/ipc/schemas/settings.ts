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

/** Appearance choice (ADR-0013); `system` follows the operating system. */
export const THEMES = ["light", "dark", "system"] as const;
export const ThemeSchema = z.enum(THEMES);
export type Theme = z.infer<typeof ThemeSchema>;

/** `UiSettings`: interface settings (ADR-0013). */
export const UiSettingsSchema = z.strictObject({ theme: ThemeSchema });
export type UiSettings = z.infer<typeof UiSettingsSchema>;
