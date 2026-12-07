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

/** Choices offered on the Editor page (ADR-0016). */
export const FONT_SIZES = [11, 12, 13, 14, 16] as const;
export const TAB_SIZES = [2, 4] as const;

/** `EditorSettings`: how code editors look and behave (ADR-0016). */
export const EditorSettingsSchema = z.strictObject({
  fontSize: z.union(FONT_SIZES.map((size) => z.literal(size))),
  tabSize: z.union(TAB_SIZES.map((size) => z.literal(size))),
  wordWrap: z.boolean(),
  autoPretty: z.boolean(),
  autoCloseBrackets: z.boolean(),
});
export type EditorSettings = z.infer<typeof EditorSettingsSchema>;

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  fontSize: 12,
  tabSize: 2,
  wordWrap: false,
  autoPretty: true,
  autoCloseBrackets: true,
};

/** `UiSettings`: interface settings (ADR-0013, ADR-0016). */
export const UiSettingsSchema = z.strictObject({
  theme: ThemeSchema,
  editor: EditorSettingsSchema,
});
export type UiSettings = z.infer<typeof UiSettingsSchema>;

/** History limits offered on the Data page; `0` records nothing (ADR-0016). */
export const HISTORY_LIMITS = [0, 100, 500, 1000] as const;

/** `DataSettings` (ADR-0016). */
export const DataSettingsSchema = z.strictObject({
  historyLimit: z.union(HISTORY_LIMITS.map((limit) => z.literal(limit))),
});
export type DataSettings = z.infer<typeof DataSettingsSchema>;

/** `data_location` result. */
export const DataLocationSchema = z.strictObject({ dataDir: z.string() });
export type DataLocation = z.infer<typeof DataLocationSchema>;
