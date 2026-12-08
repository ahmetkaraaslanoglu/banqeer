import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getDataLocation,
  getDataSettings,
  resetData,
  revealDataFolder,
  updateDataSettings,
} from "./data";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

describe("data commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("gets and updates the data settings", async () => {
    invokeMock.mockResolvedValueOnce({ historyLimit: 500 });
    await expect(getDataSettings()).resolves.toEqual({ historyLimit: 500 });
    expect(invokeMock).toHaveBeenLastCalledWith("data_settings_get", undefined);

    invokeMock.mockResolvedValueOnce({ historyLimit: 100 });
    await expect(updateDataSettings({ historyLimit: 100 })).resolves.toEqual({
      historyLimit: 100,
    });
    expect(invokeMock).toHaveBeenLastCalledWith("data_settings_update", {
      settings: { historyLimit: 100 },
    });
  });

  it("rejects an unsupported stored limit", async () => {
    invokeMock.mockResolvedValue({ historyLimit: 7 });
    await expect(getDataSettings()).rejects.toThrow();
  });

  it("gets the location, reveals, and resets", async () => {
    invokeMock.mockResolvedValueOnce({ dataDir: "/data" });
    await expect(getDataLocation()).resolves.toEqual({ dataDir: "/data" });
    expect(invokeMock).toHaveBeenLastCalledWith("data_location", undefined);

    invokeMock.mockResolvedValueOnce(null);
    await expect(revealDataFolder()).resolves.toBeUndefined();
    expect(invokeMock).toHaveBeenLastCalledWith("data_reveal", undefined);

    invokeMock.mockResolvedValueOnce(null);
    await expect(resetData()).resolves.toBeUndefined();
    expect(invokeMock).toHaveBeenLastCalledWith("data_reset", undefined);
  });
});
