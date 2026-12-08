import { z } from "zod";

import { invokeCommand } from "../client";
import { AppInfoSchema, AppLinkSchema, type AppInfo, type AppLink } from "../schemas/app";

/** `app_info`: product name and version of the running app. */
export function getAppInfo(): Promise<AppInfo> {
  return invokeCommand("app_info", undefined, AppInfoSchema);
}

/** `app_open_link`: open a project page in the default browser. */
export async function openAppLink(link: AppLink): Promise<void> {
  await invokeCommand("app_open_link", { link: AppLinkSchema.parse(link) }, z.null());
}
