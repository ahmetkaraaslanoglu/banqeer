import { create } from "zustand";

import { useCollectionsStore } from "@/features/collections/store";
import { useEnvironmentsStore } from "@/features/environments/store";
import { useHistoryStore } from "@/features/history/store";
import { useTabsStore } from "@/features/tabs/store";
import {
  getDataLocation,
  getDataSettings,
  resetData,
  revealDataFolder,
  updateDataSettings,
} from "@/lib/ipc/commands/data";
import { IpcError, type AppError } from "@/lib/ipc/errors";
import type { DataSettings } from "@/lib/ipc/schemas/settings";

export type DataState = {
  settings: DataSettings | null;
  dataDir: string | null;
  busy: boolean;
  error: AppError | null;
  /** Loads the data settings and the data folder. */
  load: () => Promise<void>;
  /** Stores a new history limit (a lower one prunes at once) and reloads history. */
  setHistoryLimit: (historyLimit: DataSettings["historyLimit"]) => Promise<void>;
  /** Shows the data folder in the file manager. */
  reveal: () => Promise<void>;
  /** Deletes all user data (settings kept) and reloads the stores; returns success. */
  reset: () => Promise<boolean>;
};

function toAppError(error: unknown): AppError {
  return error instanceof IpcError
    ? error.appError
    : { code: "internal", message: "Unexpected error." };
}

function reloadHistory() {
  const history = useHistoryStore.getState();
  if (history.status !== "idle") void history.load();
}

export const useDataStore = create<DataState>()((set) => ({
  settings: null,
  dataDir: null,
  busy: false,
  error: null,

  load: async () => {
    set({ error: null });
    try {
      const [settings, location] = await Promise.all([getDataSettings(), getDataLocation()]);
      set({ settings, dataDir: location.dataDir });
    } catch (error: unknown) {
      set({ error: toAppError(error) });
    }
  },

  setHistoryLimit: async (historyLimit) => {
    set({ busy: true, error: null });
    try {
      const settings = await updateDataSettings({ historyLimit });
      set({ settings, busy: false });
      reloadHistory();
    } catch (error: unknown) {
      set({ busy: false, error: toAppError(error) });
    }
  },

  reveal: async () => {
    set({ error: null });
    try {
      await revealDataFolder();
    } catch (error: unknown) {
      set({ error: toAppError(error) });
    }
  },

  reset: async () => {
    set({ busy: true, error: null });
    try {
      await resetData();
    } catch (error: unknown) {
      set({ busy: false, error: toAppError(error) });
      return false;
    }
    // The tab session is gone in Rust: drop the open tabs here too, then
    // reload everything from the empty database.
    useTabsStore.setState({ tabs: [], activeTabId: null, executions: {}, error: null });
    await Promise.all([
      useCollectionsStore.getState().load(),
      useEnvironmentsStore.getState().load(),
      useHistoryStore.getState().load(),
    ]);
    set({ busy: false });
    return true;
  },
}));
