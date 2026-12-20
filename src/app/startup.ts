import type { StoreApi, UseBoundStore } from "zustand";

import { useCollectionsStore } from "@/features/collections/store";
import { useEnvironmentsStore } from "@/features/environments/store";
import { useSettingsStore } from "@/features/settings/store";
import { useUiSettingsStore } from "@/features/settings/ui-store";
import { useTabsStore } from "@/features/tabs/store";
import { useWorkspacesStore } from "@/features/workspaces/store";
import type { AppError } from "@/lib/ipc/errors";

type LoadStatus = "idle" | "loading" | "ready" | "error";
type LoadableState = { status: LoadStatus; error: AppError | null; load: () => Promise<void> };
type LoadableStore = UseBoundStore<StoreApi<LoadableState>>;

/** The stores loaded at startup (`system-overview.md`, key flow "Startup"). */
const STARTUP_STORES: readonly LoadableStore[] = [
  useUiSettingsStore,
  useSettingsStore,
  useCollectionsStore,
  useEnvironmentsStore,
  useTabsStore,
];

let started: Promise<void> | null = null;

/** Loads every startup store in parallel; each records its own status. */
export function startApp(): Promise<void> {
  // The workspace list is not needed to start; it fills the switcher.
  void useWorkspacesStore.getState().load();
  started ??= loadStores(STARTUP_STORES);
  return started;
}

/** Loads again only the stores whose load failed. */
export function retryFailed(): Promise<void> {
  return loadStores(STARTUP_STORES.filter((store) => store.getState().status === "error"));
}

/** Forgets that startup ran (tests only). */
export function resetStartup(): void {
  started = null;
}

async function loadStores(stores: readonly LoadableStore[]): Promise<void> {
  await Promise.all(stores.map((store) => store.getState().load()));
}

export type StartupState =
  { status: "loading" } | { status: "ready" } | { status: "error"; error: AppError };

/** The combined startup state: `error` if any store failed, `ready` when all are. */
export function useStartup(): StartupState {
  const uiSettings = useLoadState(useUiSettingsStore);
  const settings = useLoadState(useSettingsStore);
  const collections = useLoadState(useCollectionsStore);
  const environments = useLoadState(useEnvironmentsStore);
  const tabs = useLoadState(useTabsStore);
  const states = [uiSettings, settings, collections, environments, tabs];
  const failed = states.find((state) => state.status === "error");
  if (failed) {
    return {
      status: "error",
      error: failed.error ?? { code: "internal", message: "Unexpected error." },
    };
  }
  return states.every((state) => state.status === "ready")
    ? { status: "ready" }
    : { status: "loading" };
}

function useLoadState(store: LoadableStore): { status: LoadStatus; error: AppError | null } {
  const status = store((state) => state.status);
  const error = store((state) => state.error);
  return { status, error };
}
