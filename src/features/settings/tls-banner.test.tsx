import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useNavigationStore } from "@/app/navigation";
import type { HttpSettings } from "@/lib/ipc/schemas/settings";

import { useSettingsStore } from "./store";
import { TlsBanner } from "./tls-banner";

vi.mock("@/lib/ipc/commands/settings", () => ({}));

const off: HttpSettings = { timeoutMs: 0, followRedirects: true, verifyTls: false };

describe("TlsBanner", () => {
  afterEach(() => {
    cleanup();
  });

  it("is hidden while verification is on or settings are not loaded", () => {
    useSettingsStore.setState({ settings: { ...off, verifyTls: true } });
    const { rerender } = render(<TlsBanner />);
    expect(screen.queryByRole("alert")).toBeNull();
    useSettingsStore.setState({ settings: null });
    rerender(<TlsBanner />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("warns while verification is off, with no way to dismiss it", () => {
    useSettingsStore.setState({ settings: off, saving: false });
    render(<TlsBanner />);
    expect(screen.getByRole("alert").textContent).toContain("TLS certificate verification is off.");
    expect(screen.queryByRole("button", { name: /dismiss|close/i })).toBeNull();
  });

  it("turns verification on and opens Settings", async () => {
    const update = vi.fn(() => Promise.resolve());
    useSettingsStore.setState({ settings: off, saving: false, update });
    useNavigationStore.setState({ section: "collections", sidebarOpen: false });
    render(<TlsBanner />);
    await userEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(useNavigationStore.getState()).toMatchObject({ section: "settings", sidebarOpen: true });
    await userEvent.click(screen.getByRole("button", { name: "Turn on" }));
    expect(update).toHaveBeenCalledWith({ ...off, verifyTls: true });
  });
});
