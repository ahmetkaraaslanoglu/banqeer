import { beforeEach, describe, expect, it, vi } from "vitest";

import { getSettings, updateSettings } from "./settings";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const settings = { timeoutMs: 5000, followRedirects: false, verifyTls: true };

describe("settings commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("getSettings calls settings_get without arguments", async () => {
    invokeMock.mockResolvedValue(settings);

    await expect(getSettings()).resolves.toEqual(settings);
    expect(invokeMock).toHaveBeenCalledWith("settings_get", undefined);
  });

  it("updateSettings passes the settings under the `settings` argument", async () => {
    invokeMock.mockResolvedValue(settings);

    await expect(updateSettings(settings)).resolves.toEqual(settings);
    expect(invokeMock).toHaveBeenCalledWith("settings_update", { settings });
  });

  it("rejects a result that does not match the schema", async () => {
    invokeMock.mockResolvedValue({ ...settings, timeoutMs: -1 });

    await expect(getSettings()).rejects.toMatchObject({ code: "internal" });
  });
});
