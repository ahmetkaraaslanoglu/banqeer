import { z } from "zod";

import { invokeCommand } from "../client";
import {
  DataLocationSchema,
  DataSettingsSchema,
  type DataLocation,
  type DataSettings,
} from "../schemas/settings";

/** `data_settings_get`: the stored data settings (ADR-0016). */
export function getDataSettings(): Promise<DataSettings> {
  return invokeCommand("data_settings_get", undefined, DataSettingsSchema);
}

/** `data_settings_update`: persist; a lower history limit prunes at once. */
export function updateDataSettings(settings: DataSettings): Promise<DataSettings> {
  return invokeCommand("data_settings_update", { settings }, DataSettingsSchema);
}

/** `data_location`: the app data directory. */
export function getDataLocation(): Promise<DataLocation> {
  return invokeCommand("data_location", undefined, DataLocationSchema);
}

/** `data_reveal`: show the database file in the file manager. */
export async function revealDataFolder(): Promise<void> {
  await invokeCommand("data_reveal", undefined, z.null());
}

/** `data_reset`: delete collections, environments, history, and tabs; keep settings. */
export async function resetData(): Promise<void> {
  await invokeCommand("data_reset", undefined, z.null());
}
