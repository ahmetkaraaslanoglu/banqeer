import { create } from "zustand";

import { openAppLink } from "@/lib/ipc/commands/app";
import * as ipc from "@/lib/ipc/commands/update";
import { IpcError } from "@/lib/ipc/errors";
import type { UpdateInfo, UpdateSettings } from "@/lib/ipc/schemas/update";
import { toast } from "@/lib/toast";

/** Automatic checks run at most this often (ADR-0022). */
export const AUTO_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

const DEFAULT_SETTINGS: UpdateSettings = {
  autoCheck: null,
  lastCheckedAt: null,
  lastNotifiedVersion: null,
};

function message(error: unknown): string {
  return error instanceof IpcError ? error.appError.message : "Unexpected error.";
}

/** Opens the latest release page; failures become a notification. */
export function openDownloadPage(): void {
  openAppLink("releases").catch((error: unknown) => {
    toast.error("Couldn't open the page", message(error));
  });
}

/** Whether an automatic check is due at `now`. */
export function autoCheckDue(settings: UpdateSettings, now: number): boolean {
  if (settings.autoCheck !== true) return false;
  if (settings.lastCheckedAt === null) return true;
  const last = Date.parse(settings.lastCheckedAt);
  return Number.isNaN(last) || now - last >= AUTO_CHECK_INTERVAL_MS;
}

export type UpdatesState = {
  settings: UpdateSettings;
  /** The last manual or automatic result. */
  result: UpdateInfo | null;
  checking: boolean;
  /** The one-time "check automatically?" question is showing. */
  asking: boolean;
  /** Loads the settings, asks once, and runs the automatic check when due. */
  start: (now?: number) => Promise<void>;
  /** The manual check (Settings → About); returns the result or `null`. */
  checkNow: () => Promise<UpdateInfo | null>;
  setAutoCheck: (on: boolean) => Promise<void>;
};

/** Update checks (ADR-0022): manual, and daily when the user turned it on. */
export const useUpdatesStore = create<UpdatesState>()((set, get) => {
  const save = async (settings: UpdateSettings) => {
    set({ settings });
    try {
      await ipc.updateUpdateSettings(settings);
    } catch (error: unknown) {
      toast.error("Couldn't save the update setting", message(error));
    }
  };

  /** A silent check; notifies once per new version. */
  const automaticCheck = async (now: number) => {
    let info: UpdateInfo;
    try {
      info = await ipc.checkForUpdate();
    } catch {
      return; // Failed automatic checks stay quiet.
    }
    set({ result: info });
    const settings = { ...get().settings, lastCheckedAt: new Date(now).toISOString() };
    if (info.available && settings.lastNotifiedVersion !== info.latestVersion) {
      toast.action(
        `banqeer ${info.latestVersion} is available`,
        `You have ${info.currentVersion}.`,
        { label: "Download", onClick: openDownloadPage },
      );
      settings.lastNotifiedVersion = info.latestVersion;
    }
    await save(settings);
  };

  return {
    settings: DEFAULT_SETTINGS,
    result: null,
    checking: false,
    asking: false,

    start: async (now = Date.now()) => {
      let settings: UpdateSettings;
      try {
        settings = await ipc.getUpdateSettings();
      } catch {
        return;
      }
      set({ settings });
      if (settings.autoCheck === null) {
        set({ asking: true });
        return;
      }
      if (autoCheckDue(settings, now)) await automaticCheck(now);
    },

    checkNow: async () => {
      set({ checking: true });
      try {
        const info = await ipc.checkForUpdate();
        set({ result: info });
        return info;
      } catch (error: unknown) {
        toast.error("Couldn't check for updates", message(error));
        return null;
      } finally {
        set({ checking: false });
      }
    },

    setAutoCheck: async (on) => {
      set({ asking: false });
      await save({ ...get().settings, autoCheck: on });
      if (on && autoCheckDue(get().settings, Date.now())) await automaticCheck(Date.now());
    },
  };
});
