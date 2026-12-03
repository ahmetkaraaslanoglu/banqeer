import { invokeCommand } from "../client";
import {
  HttpSettingsSchema,
  UiSettingsSchema,
  type HttpSettings,
  type UiSettings,
} from "../schemas/settings";

/** `settings_get`: the current global HTTP settings. */
export function getSettings(): Promise<HttpSettings> {
  return invokeCommand("settings_get", undefined, HttpSettingsSchema);
}

/** `settings_update`: persist and apply new HTTP settings; returns the stored value. */
export function updateSettings(settings: HttpSettings): Promise<HttpSettings> {
  return invokeCommand("settings_update", { settings }, HttpSettingsSchema);
}

/** `ui_settings_get`: the stored interface settings. */
export function getUiSettings(): Promise<UiSettings> {
  return invokeCommand("ui_settings_get", undefined, UiSettingsSchema);
}

/** `ui_settings_update`: persist interface settings (Rust also sets the window theme). */
export function updateUiSettings(settings: UiSettings): Promise<UiSettings> {
  return invokeCommand("ui_settings_update", { settings }, UiSettingsSchema);
}
