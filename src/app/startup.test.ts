import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCollectionsStore } from "@/features/collections/store";
import { useEnvironmentsStore } from "@/features/environments/store";
import { useSettingsStore } from "@/features/settings/store";
import { useUiSettingsStore } from "@/features/settings/ui-store";
import { useTabsStore } from "@/features/tabs/store";

import { resetStartup, retryFailed, startApp, useStartup } from "./startup";

vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

const failure = { code: "database" as const, message: "The database could not be opened." };

type Store =
  | typeof useUiSettingsStore
  | typeof useSettingsStore
  | typeof useCollectionsStore
  | typeof useEnvironmentsStore
  | typeof useTabsStore;

const stores: Store[] = [
  useUiSettingsStore,
  useSettingsStore,
  useCollectionsStore,
  useEnvironmentsStore,
  useTabsStore,
];

/** Replaces `load` with a mock that marks the store ready (or failed). */
function stubLoad(store: Store, fails = false) {
  const load = vi.fn(() => {
    (store as typeof useSettingsStore).setState(
      fails ? { status: "error", error: failure } : { status: "ready", error: null },
    );
    return Promise.resolve();
  });
  (store as typeof useSettingsStore).setState({ load, status: "idle", error: null });
  return load;
}

describe("startup", () => {
  beforeEach(() => {
    resetStartup();
  });

  it("loads every store once, even when started twice", async () => {
    const loads = stores.map((store) => stubLoad(store));
    const { result } = renderHook(() => useStartup());
    expect(result.current.status).toBe("loading");

    await act(async () => {
      await Promise.all([startApp(), startApp()]);
    });

    for (const load of loads) expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("ready");
  });

  it("reports the first failure and retries only the failed store", async () => {
    const uiLoad = stubLoad(useUiSettingsStore);
    const [settingsLoad, collectionsLoad, environmentsLoad, tabsLoad] = [
      stubLoad(useSettingsStore),
      stubLoad(useCollectionsStore, true),
      stubLoad(useEnvironmentsStore),
      stubLoad(useTabsStore),
    ];
    const { result } = renderHook(() => useStartup());

    await act(async () => {
      await startApp();
    });
    expect(result.current).toEqual({ status: "error", error: failure });

    const fixedLoad = stubLoad(useCollectionsStore);
    useCollectionsStore.setState({ status: "error", error: failure });
    await act(async () => {
      await retryFailed();
    });

    expect(fixedLoad).toHaveBeenCalledTimes(1);
    expect(collectionsLoad).toHaveBeenCalledTimes(1);
    for (const load of [uiLoad, settingsLoad, environmentsLoad, tabsLoad]) {
      expect(load).toHaveBeenCalledTimes(1);
    }
    expect(result.current.status).toBe("ready");
  });
});
