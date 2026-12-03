import { create } from "zustand";

import { getUiSettings, updateUiSettings } from "@/lib/ipc/commands/settings";
import { IpcError, type AppError } from "@/lib/ipc/errors";
import type { Theme, UiSettings } from "@/lib/ipc/schemas/settings";

export type UiSettingsStatus = "idle" | "loading" | "ready" | "error";

export type UiSettingsState = {
  uiSettings: UiSettings;
  status: UiSettingsStatus;
  error: AppError | null;
  /** Loads the interface settings from Rust. */
  load: () => Promise<void>;
  /** Shows `theme` at once and stores it; on failure the previous theme comes back. */
  setTheme: (theme: Theme) => Promise<void>;
};

function toAppError(error: unknown): AppError {
  return error instanceof IpcError
    ? error.appError
    : { code: "internal", message: "Unexpected error." };
}

// Only the latest `setTheme` may roll back or confirm (quick repeated clicks).
let latestChange = 0;

export const useUiSettingsStore = create<UiSettingsState>()((set, get) => ({
  uiSettings: { theme: "system" },
  status: "idle",
  error: null,

  load: async () => {
    set({ status: "loading", error: null });
    try {
      const uiSettings = await getUiSettings();
      set({ uiSettings, status: "ready" });
    } catch (error: unknown) {
      set({ status: "error", error: toAppError(error) });
    }
  },

  setTheme: async (theme) => {
    const call = ++latestChange;
    const previous = get().uiSettings;
    set({ uiSettings: { ...previous, theme }, error: null });
    try {
      const stored = await updateUiSettings({ ...previous, theme });
      if (call === latestChange) set({ uiSettings: stored });
    } catch (error: unknown) {
      if (call === latestChange) set({ uiSettings: previous, error: toAppError(error) });
    }
  },
}));
