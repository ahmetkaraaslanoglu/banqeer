import { invokeCommand } from "../client";
import { HttpSettingsSchema, type HttpSettings } from "../schemas/settings";

/** `settings_get`: the current global HTTP settings. */
export function getSettings(): Promise<HttpSettings> {
  return invokeCommand("settings_get", undefined, HttpSettingsSchema);
}

/** `settings_update`: persist and apply new HTTP settings; returns the stored value. */
export function updateSettings(settings: HttpSettings): Promise<HttpSettings> {
  return invokeCommand("settings_update", { settings }, HttpSettingsSchema);
}
