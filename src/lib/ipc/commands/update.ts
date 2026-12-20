import { invokeCommand } from "../client";
import {
  UpdateInfoSchema,
  UpdateSettingsSchema,
  type UpdateInfo,
  type UpdateSettings,
} from "../schemas/update";

/** `update_check`: compare with the latest release on GitHub. */
export function checkForUpdate(): Promise<UpdateInfo> {
  return invokeCommand("update_check", undefined, UpdateInfoSchema);
}

/** `update_settings_get`: the update check settings. */
export function getUpdateSettings(): Promise<UpdateSettings> {
  return invokeCommand("update_settings_get", undefined, UpdateSettingsSchema);
}

/** `update_settings_update`: replace the update check settings. */
export function updateUpdateSettings(settings: UpdateSettings): Promise<UpdateSettings> {
  return invokeCommand("update_settings_update", { settings }, UpdateSettingsSchema);
}
