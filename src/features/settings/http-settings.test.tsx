import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HttpSettings as Settings } from "@/lib/ipc/schemas/settings";

import { HttpSettings } from "./http-settings";
import { useSettingsStore } from "./store";
import { parseTimeoutSeconds } from "./timeout";

vi.mock("@/lib/ipc/commands/settings", () => ({}));

const defaults: Settings = { timeoutMs: 0, followRedirects: true, verifyTls: true };

let update: ReturnType<typeof vi.fn<(next: Settings) => Promise<void>>>;

function setup(settings: Settings | null = defaults) {
  update = vi.fn((next: Settings) => {
    useSettingsStore.setState({ settings: next });
    return Promise.resolve();
  });
  useSettingsStore.setState({ settings, status: "ready", error: null, saving: false, update });
  render(<HttpSettings />);
}

const field = () => screen.getByRole("textbox", { name: "Request timeout in seconds" });

describe("parseTimeoutSeconds", () => {
  it("accepts whole seconds in range only", () => {
    expect(parseTimeoutSeconds(" 30 ")).toBe(30);
    expect(parseTimeoutSeconds("0")).toBe(0);
    expect(parseTimeoutSeconds("86400")).toBe(86_400);
    for (const text of ["", "-1", "1.5", "abc", "86401", "1e3"]) {
      expect(parseTimeoutSeconds(text)).toBeNull();
    }
  });
});

describe("HttpSettings", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    useSettingsStore.setState({ settings: null });
  });

  it("shows the stored values", () => {
    setup({ timeoutMs: 30_000, followRedirects: false, verifyTls: true });
    expect(field()).toHaveProperty("value", "30");
    expect(
      screen.getByRole("switch", { name: "Follow redirects" }).getAttribute("aria-checked"),
    ).toBe("false");
    expect(
      screen.getByRole("switch", { name: "Verify TLS certificates" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("disables the controls until the settings are loaded", () => {
    setup(null);
    expect(screen.getByRole("switch", { name: "Follow redirects" })).toHaveProperty(
      "disabled",
      true,
    );
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("saves the timeout in milliseconds on Enter and on blur", async () => {
    setup();
    await userEvent.clear(field());
    await userEvent.type(field(), "45{Enter}");
    expect(update).toHaveBeenLastCalledWith({ ...defaults, timeoutMs: 45_000 });

    await userEvent.clear(field());
    await userEvent.type(field(), "5");
    await userEvent.tab();
    expect(update).toHaveBeenLastCalledWith({ ...defaults, timeoutMs: 5_000 });
  });

  it("keeps invalid input local", async () => {
    setup();
    await userEvent.clear(field());
    await userEvent.type(field(), "1.5{Enter}");
    expect(update).not.toHaveBeenCalled();
    expect(screen.getByText("Enter whole seconds (0–86400).")).toBeDefined();
    expect(field().getAttribute("aria-invalid")).toBe("true");
  });

  it("picks presets from the menu, with the current one checked", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Timeout presets" }));
    const items = screen.getAllByRole("menuitemradio");
    expect(items.map((item) => item.textContent)).toEqual([
      "No limit",
      "5 seconds",
      "10 seconds",
      "30 seconds",
      "1 minute",
      "2 minutes",
      "5 minutes",
    ]);
    expect(items[0]?.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(screen.getByRole("menuitemradio", { name: "1 minute" }));
    expect(update).toHaveBeenLastCalledWith({ ...defaults, timeoutMs: 60_000 });
    expect(field()).toHaveProperty("value", "60");
  });

  it("shows ∞ for 0 (no limit)", () => {
    setup();
    expect(screen.getByText("∞")).toBeDefined();
  });

  it("toggles redirects", async () => {
    setup();
    await userEvent.click(screen.getByRole("switch", { name: "Follow redirects" }));
    expect(update).toHaveBeenCalledWith({ ...defaults, followRedirects: false });
  });

  it("asks before turning TLS verification off; Cancel keeps it on", async () => {
    setup();
    const tls = screen.getByRole("switch", { name: "Verify TLS certificates" });
    await userEvent.click(tls);
    expect(
      screen.getByRole("alertdialog", { name: "Turn off certificate verification?" }),
    ).toBeDefined();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(update).not.toHaveBeenCalled();

    await userEvent.click(tls);
    await userEvent.click(screen.getByRole("button", { name: "Turn off" }));
    expect(update).toHaveBeenCalledWith({ ...defaults, verifyTls: false });
  });

  it("turns TLS verification on at once", async () => {
    setup({ ...defaults, verifyTls: false });
    await userEvent.click(screen.getByRole("switch", { name: "Verify TLS certificates" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(update).toHaveBeenCalledWith(defaults);
  });

  it("shows the store error", () => {
    setup();
    cleanup();
    useSettingsStore.setState({ error: { code: "database", message: "Disk full." } });
    render(<HttpSettings />);
    expect(screen.getByRole("alert").textContent).toBe("Disk full.");
  });
});
