import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCollectionsStore } from "@/features/collections/store";
import { useEnvironmentsStore } from "@/features/environments/store";
import { useHistoryStore } from "@/features/history/store";
import { useTabsStore } from "@/features/tabs/store";
import { IpcError } from "@/lib/ipc/errors";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";

import { useDataStore } from "./data-store";

const ipc = vi.hoisted(() => ({
  getDataSettings: vi.fn(),
  getDataLocation: vi.fn(),
  updateDataSettings: vi.fn(),
  revealDataFolder: vi.fn(),
  resetData: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/data", () => ipc);
vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

const ioError = new IpcError({ code: "io", message: "The data folder could not be shown." });

function state() {
  return useDataStore.getState();
}

describe("data store", () => {
  const reloads = {
    collections: vi.fn(() => Promise.resolve()),
    environments: vi.fn(() => Promise.resolve()),
    history: vi.fn(() => Promise.resolve()),
  };

  beforeEach(() => {
    for (const mock of [...Object.values(ipc), ...Object.values(reloads)]) mock.mockReset();
    useDataStore.setState({ settings: null, dataDir: null, busy: false, error: null });
    useCollectionsStore.setState({ load: reloads.collections });
    useEnvironmentsStore.setState({ load: reloads.environments });
    useHistoryStore.setState({ status: "ready", load: reloads.history });
  });

  it("loads the settings and the data folder", async () => {
    ipc.getDataSettings.mockResolvedValue({ historyLimit: 100 });
    ipc.getDataLocation.mockResolvedValue({ dataDir: "/data" });
    await state().load();
    expect(state()).toMatchObject({ settings: { historyLimit: 100 }, dataDir: "/data" });
  });

  it("stores a history limit and reloads loaded history", async () => {
    ipc.updateDataSettings.mockResolvedValue({ historyLimit: 0 });
    await state().setHistoryLimit(0);
    expect(ipc.updateDataSettings).toHaveBeenCalledWith({ historyLimit: 0 });
    expect(state().settings).toEqual({ historyLimit: 0 });
    expect(reloads.history).toHaveBeenCalled();
  });

  it("records failures", async () => {
    ipc.revealDataFolder.mockRejectedValue(ioError);
    await state().reveal();
    expect(state().error?.message).toBe("The data folder could not be shown.");
  });

  it("resets: empties the tabs and reloads every store", async () => {
    ipc.resetData.mockResolvedValue(undefined);
    useTabsStore.setState({
      tabs: [
        {
          id: "t1",
          requestId: null,
          collectionId: null,
          folderId: null,
          title: "T",
          draft: createEmptyDraft(),
          savedDraft: null,
        },
      ],
      activeTabId: "t1",
    });
    await expect(state().reset()).resolves.toBe(true);
    expect(useTabsStore.getState()).toMatchObject({ tabs: [], activeTabId: null });
    expect(reloads.collections).toHaveBeenCalled();
    expect(reloads.environments).toHaveBeenCalled();
    expect(reloads.history).toHaveBeenCalled();
    expect(state().busy).toBe(false);
  });

  it("keeps everything when the reset fails", async () => {
    ipc.resetData.mockRejectedValue(ioError);
    await expect(state().reset()).resolves.toBe(false);
    expect(reloads.collections).not.toHaveBeenCalled();
    expect(state().error?.code).toBe("io");
  });
});
