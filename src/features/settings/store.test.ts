import { beforeEach, describe, expect, it, vi } from "vitest";

import { IpcError } from "@/lib/ipc/errors";
import type { HttpSettings } from "@/lib/ipc/schemas/settings";

import { selectTlsVerificationDisabled, useSettingsStore } from "./store";

const ipc = vi.hoisted(() => ({ getSettings: vi.fn(), updateSettings: vi.fn() }));
vi.mock("@/lib/ipc/commands/settings", () => ipc);

const defaults: HttpSettings = { timeoutMs: 0, followRedirects: true, verifyTls: true };
const changed: HttpSettings = { timeoutMs: 10_000, followRedirects: false, verifyTls: false };
const dbError = new IpcError({ code: "database", message: "A database error occurred." });

describe("settings store", () => {
  beforeEach(() => {
    ipc.getSettings.mockReset();
    ipc.updateSettings.mockReset();
    useSettingsStore.setState({ settings: null, status: "idle", saving: false, error: null });
  });

  it("load stores the settings", async () => {
    ipc.getSettings.mockResolvedValue(defaults);

    await useSettingsStore.getState().load();

    const state = useSettingsStore.getState();
    expect(state.status).toBe("ready");
    expect(state.settings).toEqual(defaults);
    expect(state.error).toBeNull();
  });

  it("load records the AppError on failure", async () => {
    ipc.getSettings.mockRejectedValue(dbError);

    await useSettingsStore.getState().load();

    const state = useSettingsStore.getState();
    expect(state.status).toBe("error");
    expect(state.settings).toBeNull();
    expect(state.error?.code).toBe("database");
  });

  it("update replaces the settings with the stored value", async () => {
    useSettingsStore.setState({ settings: defaults, status: "ready" });
    ipc.updateSettings.mockResolvedValue(changed);

    await useSettingsStore.getState().update(changed);

    expect(ipc.updateSettings).toHaveBeenCalledWith(changed);
    const state = useSettingsStore.getState();
    expect(state.settings).toEqual(changed);
    expect(state.saving).toBe(false);
  });

  it("update keeps the previous settings on failure", async () => {
    useSettingsStore.setState({ settings: defaults, status: "ready" });
    ipc.updateSettings.mockRejectedValue(dbError);

    await useSettingsStore.getState().update(changed);

    const state = useSettingsStore.getState();
    expect(state.settings).toEqual(defaults);
    expect(state.status).toBe("ready");
    expect(state.saving).toBe(false);
    expect(state.error?.code).toBe("database");
  });

  it("ignores an older update that finishes after a newer one", async () => {
    useSettingsStore.setState({ settings: defaults, status: "ready" });
    const older: HttpSettings = { ...defaults, timeoutMs: 1_000 };
    let resolveOlder: (value: HttpSettings) => void = () => undefined;
    ipc.updateSettings
      .mockReturnValueOnce(
        new Promise<HttpSettings>((resolve) => {
          resolveOlder = resolve;
        }),
      )
      .mockResolvedValueOnce(changed);

    const first = useSettingsStore.getState().update(older);
    await useSettingsStore.getState().update(changed);
    resolveOlder(older);
    await first;

    const state = useSettingsStore.getState();
    expect(state.settings).toEqual(changed);
    expect(state.saving).toBe(false);
  });

  it("maps unexpected errors to internal", async () => {
    ipc.getSettings.mockRejectedValue(new Error("boom"));

    await useSettingsStore.getState().load();

    expect(useSettingsStore.getState().error?.code).toBe("internal");
  });

  it("selectTlsVerificationDisabled is true only when verifyTls is false", () => {
    const base = useSettingsStore.getState();
    expect(selectTlsVerificationDisabled({ ...base, settings: null })).toBe(false);
    expect(selectTlsVerificationDisabled({ ...base, settings: defaults })).toBe(false);
    expect(selectTlsVerificationDisabled({ ...base, settings: changed })).toBe(true);
  });
});
