import { z } from "zod";

/** Result of `app_info`. */
export const AppInfoSchema = z.strictObject({
  name: z.string(),
  version: z.string(),
});
export type AppInfo = z.infer<typeof AppInfoSchema>;

/** Input of `app_open_link`: a fixed project page, never a URL. */
export const AppLinkSchema = z.enum(["repository", "issues", "license", "releases"]);
export type AppLink = z.infer<typeof AppLinkSchema>;
