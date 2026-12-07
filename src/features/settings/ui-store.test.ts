import { beforeEach, describe, expect, it, vi } from "vitest";

import { IpcError } from "@/lib/ipc/errors";

import { useUiSettingsStore } from "./ui-store";
import { DEFAULT_EDITOR_SETTINGS } from "@/lib/ipc/schemas/settings";

const ipc = vi.hoisted(() => ({
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
  getUiSettings: vi.fn(),
  updateUiSettings: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/settings", () => ipc);

const dbError = new IpcError({ code: "database", message: "A database error occurred." });

function state() {
  return useUiSettingsStore.getState();
}

describe("ui settings store", () => {
  beforeEach(() => {
    for (const mock of Object.values(ipc)) mock.mockReset();
    useUiSettingsStore.setState({
      uiSettings: { theme: "system", editor: DEFAULT_EDITOR_SETTINGS },
      status: "idle",
      error: null,
    });
  });

  it("loads the settings", async () => {
    ipc.getUiSettings.mockResolvedValue({ theme: "dark", editor: DEFAULT_EDITOR_SETTINGS });
    await state().load();
    expect(state()).toMatchObject({
      uiSettings: { theme: "dark", editor: DEFAULT_EDITOR_SETTINGS },
      status: "ready",
    });
  });

  it("records a load failure", async () => {
    ipc.getUiSettings.mockRejectedValue(dbError);
    await state().load();
    expect(state()).toMatchObject({ status: "error", error: { code: "database" } });
  });

  it("shows the theme at once and stores it", async () => {
    let finish: (value: unknown) => void = () => undefined;
    ipc.updateUiSettings.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const done = state().setTheme("dark");
    expect(state().uiSettings.theme).toBe("dark");
    finish({ theme: "dark", editor: DEFAULT_EDITOR_SETTINGS });
    await done;
    expect(ipc.updateUiSettings).toHaveBeenCalledWith({
      theme: "dark",
      editor: DEFAULT_EDITOR_SETTINGS,
    });
    expect(state().error).toBeNull();
  });

  it("restores the previous theme when storing fails", async () => {
    ipc.updateUiSettings.mockRejectedValue(dbError);
    await state().setTheme("light");
    expect(state().uiSettings.theme).toBe("system");
    expect(state().error?.code).toBe("database");
  });

  it("only the latest change rolls back", async () => {
    let failFirst: (error: unknown) => void = () => undefined;
    ipc.updateUiSettings
      .mockReturnValueOnce(
        new Promise((_, reject) => {
          failFirst = reject;
        }),
      )
      .mockResolvedValueOnce({ theme: "light", editor: DEFAULT_EDITOR_SETTINGS });
    const first = state().setTheme("dark");
    await state().setTheme("light");
    failFirst(dbError);
    await first;
    expect(state().uiSettings.theme).toBe("light");
    expect(state().error).toBeNull();
  });

  it("applies an editor change at once, stores the whole settings, and rolls back on failure", async () => {
    ipc.updateUiSettings.mockImplementation((settings) => Promise.resolve(settings));
    await useUiSettingsStore.getState().setEditor({ fontSize: 14 });
    expect(ipc.updateUiSettings).toHaveBeenLastCalledWith({
      theme: "system",
      editor: { ...DEFAULT_EDITOR_SETTINGS, fontSize: 14 },
    });
    expect(useUiSettingsStore.getState().uiSettings.editor.fontSize).toBe(14);

    ipc.updateUiSettings.mockRejectedValueOnce(dbError);
    await useUiSettingsStore.getState().setEditor({ wordWrap: true });
    expect(useUiSettingsStore.getState().uiSettings.editor).toMatchObject({
      fontSize: 14,
      wordWrap: false,
    });
    expect(useUiSettingsStore.getState().error?.code).toBe("database");
  });
});
