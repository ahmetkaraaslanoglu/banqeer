import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AboutPage } from "@/features/settings/pages/about-page";
import { IpcError } from "@/lib/ipc/errors";
import type { UpdateSettings } from "@/lib/ipc/schemas/update";
import { useToastStore } from "@/lib/toast";

import { AUTO_CHECK_INTERVAL_MS, autoCheckDue, useUpdatesStore } from "./store";
import { UpdateQuestion } from "./update-question";

const ipc = vi.hoisted(() => ({
  checkForUpdate: vi.fn(),
  getUpdateSettings: vi.fn(),
  updateUpdateSettings: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/update", () => ipc);
const app = vi.hoisted(() => ({
  getAppInfo: vi.fn(() => Promise.resolve({ name: "banqeer", version: "1.3.0" })),
  openAppLink: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/lib/ipc/commands/app", () => app);

const NOW = Date.parse("2026-12-20T12:00:00.000Z");
const settings = (overrides: Partial<UpdateSettings> = {}): UpdateSettings => ({
  autoCheck: null,
  lastCheckedAt: null,
  lastNotifiedVersion: null,
  ...overrides,
});
const newer = { currentVersion: "1.3.0", latestVersion: "1.4.0", available: true };
const same = { currentVersion: "1.3.0", latestVersion: "1.3.0", available: false };

function toasts() {
  return useToastStore.getState().toasts;
}

describe("update checks", () => {
  beforeEach(() => {
    for (const mock of Object.values(ipc)) mock.mockReset();
    ipc.updateUpdateSettings.mockImplementation((value: UpdateSettings) => Promise.resolve(value));
    app.openAppLink.mockClear();
    useUpdatesStore.setState({
      settings: settings(),
      result: null,
      checking: false,
      asking: false,
    });
    useToastStore.setState({ toasts: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it("is due daily, only when turned on", () => {
    expect(autoCheckDue(settings(), NOW)).toBe(false);
    expect(autoCheckDue(settings({ autoCheck: false }), NOW)).toBe(false);
    expect(autoCheckDue(settings({ autoCheck: true }), NOW)).toBe(true);
    const recent = new Date(NOW - AUTO_CHECK_INTERVAL_MS + 60_000).toISOString();
    expect(autoCheckDue(settings({ autoCheck: true, lastCheckedAt: recent }), NOW)).toBe(false);
    const old = new Date(NOW - AUTO_CHECK_INTERVAL_MS).toISOString();
    expect(autoCheckDue(settings({ autoCheck: true, lastCheckedAt: old }), NOW)).toBe(true);
  });

  it("asks once, and checks right away when the user agrees", async () => {
    ipc.getUpdateSettings.mockResolvedValueOnce(settings());
    ipc.checkForUpdate.mockResolvedValueOnce(same);
    render(<UpdateQuestion ready />);
    const dialog = await screen.findByRole("alertdialog", {
      name: "Check for updates automatically?",
    });
    expect(dialog).toBeDefined();
    expect(ipc.checkForUpdate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Check automatically" }));
    expect(ipc.updateUpdateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ autoCheck: true }),
    );
    expect(ipc.checkForUpdate).toHaveBeenCalledTimes(1);
    expect(toasts()).toHaveLength(0);
  });

  it("remembers 'Not now' without checking", async () => {
    ipc.getUpdateSettings.mockResolvedValueOnce(settings());
    render(<UpdateQuestion ready />);
    await userEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(ipc.updateUpdateSettings).toHaveBeenCalledWith(settings({ autoCheck: false }));
    expect(ipc.checkForUpdate).not.toHaveBeenCalled();
  });

  it("notifies once per new version and records the check", async () => {
    ipc.getUpdateSettings.mockResolvedValue(settings({ autoCheck: true }));
    ipc.checkForUpdate.mockResolvedValue(newer);
    await useUpdatesStore.getState().start(NOW);
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toMatchObject({
      title: "banqeer 1.4.0 is available",
      persistent: true,
      action: { label: "Download" },
    });
    expect(ipc.updateUpdateSettings).toHaveBeenLastCalledWith({
      autoCheck: true,
      lastCheckedAt: new Date(NOW).toISOString(),
      lastNotifiedVersion: "1.4.0",
    });
    toasts()[0]?.action?.onClick();
    expect(app.openAppLink).toHaveBeenCalledWith("releases");

    // The next day, the same version is not announced again.
    useToastStore.setState({ toasts: [] });
    ipc.getUpdateSettings.mockResolvedValueOnce(
      settings({ autoCheck: true, lastNotifiedVersion: "1.4.0" }),
    );
    await useUpdatesStore.getState().start(NOW + AUTO_CHECK_INTERVAL_MS);
    expect(toasts()).toHaveLength(0);
  });

  it("stays quiet when an automatic check fails or is not due", async () => {
    ipc.getUpdateSettings.mockResolvedValueOnce(settings({ autoCheck: true }));
    ipc.checkForUpdate.mockRejectedValueOnce(
      new IpcError({ code: "network", message: "Offline." }),
    );
    await useUpdatesStore.getState().start(NOW);
    expect(toasts()).toHaveLength(0);

    ipc.getUpdateSettings.mockResolvedValueOnce(
      settings({ autoCheck: true, lastCheckedAt: new Date(NOW).toISOString() }),
    );
    await useUpdatesStore.getState().start(NOW + 1000);
    expect(ipc.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it("the About card checks on demand and toggles the automatic check", async () => {
    useUpdatesStore.setState({ settings: settings({ autoCheck: false }) });
    ipc.checkForUpdate.mockResolvedValueOnce(newer);
    render(<AboutPage />);
    await userEvent.click(screen.getByRole("button", { name: "Check now" }));
    expect(screen.getByTestId("update-status").textContent).toBe(
      "banqeer 1.4.0 is available. You have 1.3.0.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(app.openAppLink).toHaveBeenCalledWith("releases");

    ipc.checkForUpdate.mockResolvedValueOnce(same);
    await userEvent.click(screen.getByRole("button", { name: "Check now" }));
    expect(screen.getByTestId("update-status").textContent).toBe("You're up to date (1.3.0).");

    ipc.checkForUpdate.mockRejectedValueOnce(
      new IpcError({ code: "network", message: "Couldn't reach GitHub to check for updates." }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Check now" }));
    expect(toasts().at(-1)).toMatchObject({ kind: "error", title: "Couldn't check for updates" });

    ipc.checkForUpdate.mockResolvedValueOnce(same);
    await userEvent.click(screen.getByRole("switch", { name: "Check for updates automatically" }));
    expect(ipc.updateUpdateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ autoCheck: true }),
    );
  });
});
