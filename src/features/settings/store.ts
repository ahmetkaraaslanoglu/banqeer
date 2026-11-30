import { create } from "zustand";

import { getSettings, updateSettings } from "@/lib/ipc/commands/settings";
import { IpcError, type AppError } from "@/lib/ipc/errors";
import type { HttpSettings } from "@/lib/ipc/schemas/settings";

export type SettingsStatus = "idle" | "loading" | "ready" | "error";

export type SettingsState = {
  settings: HttpSettings | null;
  status: SettingsStatus;
  saving: boolean;
  error: AppError | null;
  /** Loads the settings from Rust. */
  load: () => Promise<void>;
  /** Persists `next`; on failure the previous settings are kept. */
  update: (next: HttpSettings) => Promise<void>;
};

function toAppError(error: unknown): AppError {
  return error instanceof IpcError
    ? error.appError
    : { code: "internal", message: "Unexpected error." };
}

// Only the latest `update` call may write its result: an older call that
// finishes later must not overwrite a newer one.
let latestUpdate = 0;

export const useSettingsStore = create<SettingsState>()((set) => ({
  settings: null,
  status: "idle",
  saving: false,
  error: null,

  load: async () => {
    set({ status: "loading", error: null });
    try {
      const settings = await getSettings();
      set({ settings, status: "ready" });
    } catch (error: unknown) {
      set({ status: "error", error: toAppError(error) });
    }
  },

  update: async (next) => {
    const call = ++latestUpdate;
    set({ saving: true, error: null });
    try {
      const settings = await updateSettings(next);
      if (call === latestUpdate) set({ settings, status: "ready", saving: false });
    } catch (error: unknown) {
      if (call === latestUpdate) set({ saving: false, error: toAppError(error) });
    }
  },
}));

/** True while TLS certificate verification is off (drives the warning banner). */
export function selectTlsVerificationDisabled(state: SettingsState): boolean {
  return state.settings?.verifyTls === false;
}
