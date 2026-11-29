import { z } from "zod";

/** Result of `app_info`. */
export const AppInfoSchema = z.strictObject({
  name: z.string(),
  version: z.string(),
});
export type AppInfo = z.infer<typeof AppInfoSchema>;
