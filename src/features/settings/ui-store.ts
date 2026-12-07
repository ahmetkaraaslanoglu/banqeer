import { create } from "zustand";

import { getUiSettings, updateUiSettings } from "@/lib/ipc/commands/settings";
import { IpcError, type AppError } from "@/lib/ipc/errors";
import {
  DEFAULT_EDITOR_SETTINGS,
  type EditorSettings,
  type Theme,
  type UiSettings,
} from "@/lib/ipc/schemas/settings";

export type UiSettingsStatus = "idle" | "loading" | "ready" | "error";

export type UiSettingsState = {
  uiSettings: UiSettings;
  status: UiSettingsStatus;
  error: AppError | null;
  /** Loads the interface settings from Rust. */
  load: () => Promise<void>;
  /** Shows `theme` at once and stores it; on failure the previous theme comes back. */
  setTheme: (theme: Theme) => Promise<void>;
  /** Applies an editor change at once and stores it; rolls back on failure. */
  setEditor: (patch: Partial<EditorSettings>) => Promise<void>;
};

function toAppError(error: unknown): AppError {
  return error instanceof IpcError
    ? error.appError
    : { code: "internal", message: "Unexpected error." };
}

// Only the latest change may roll back or confirm (quick repeated clicks).
let latestChange = 0;

export const useUiSettingsStore = create<UiSettingsState>()((set, get) => {
  /** Shows `next` at once and stores it; only the latest change may confirm or roll back. */
  async function change(previous: UiSettings, next: UiSettings): Promise<void> {
    const call = ++latestChange;
    set({ uiSettings: next, error: null });
    try {
      const stored = await updateUiSettings(next);
      if (call === latestChange) set({ uiSettings: stored });
    } catch (error: unknown) {
      if (call === latestChange) set({ uiSettings: previous, error: toAppError(error) });
    }
  }

  return {
    uiSettings: { theme: "system", editor: DEFAULT_EDITOR_SETTINGS },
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

    setTheme: (theme) => change(get().uiSettings, { ...get().uiSettings, theme }),

    setEditor: (patch) =>
      change(get().uiSettings, {
        ...get().uiSettings,
        editor: { ...get().uiSettings.editor, ...patch },
      }),
  };
});

/** The editor settings (for code editors). */
export function useEditorSettings(): EditorSettings {
  return useUiSettingsStore((state) => state.uiSettings.editor);
}
