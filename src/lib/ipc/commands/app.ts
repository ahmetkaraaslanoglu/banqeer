import { invokeCommand } from "../client";
import { AppInfoSchema, type AppInfo } from "../schemas/app";

/** `app_info`: product name and version of the running app. */
export function getAppInfo(): Promise<AppInfo> {
  return invokeCommand("app_info", undefined, AppInfoSchema);
}
