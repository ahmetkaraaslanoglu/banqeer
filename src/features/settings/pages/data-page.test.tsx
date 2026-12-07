import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useHistoryStore } from "@/features/history/store";

import { useDataStore } from "../data-store";
import { DataPage } from "./data-page";

vi.mock("@/lib/ipc/commands/data", () => ({}));
vi.mock("@/lib/ipc/commands/history", () => ({}));

const actions = {
  load: vi.fn(() => Promise.resolve()),
  setHistoryLimit: vi.fn(() => Promise.resolve()),
  reveal: vi.fn(() => Promise.resolve()),
  reset: vi.fn(() => Promise.resolve(true)),
};
const clear = vi.fn(() => Promise.resolve(true));

describe("DataPage", () => {
  beforeEach(() => {
    for (const mock of Object.values(actions)) mock.mockClear();
    clear.mockClear();
    vi.stubGlobal("navigator", { ...navigator, platform: "MacIntel" });
    useDataStore.setState({
      settings: { historyLimit: 500 },
      dataDir: "/Users/me/Library/Application Support/dev.banqeer.desktop",
      busy: false,
      error: null,
      ...actions,
    });
    useHistoryStore.setState({ clear });
    render(<DataPage />);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("loads and shows the history limit and the data folder", () => {
    expect(actions.load).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "History limit" }).textContent).toBe("Keep last 500");
    expect(screen.getByTestId("data-dir").textContent).toContain("dev.banqeer.desktop");
  });

  it("changes the history limit", async () => {
    await userEvent.click(screen.getByRole("button", { name: "History limit" }));
    expect(screen.getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual([
      "Keep last 100",
      "Keep last 500",
      "Keep last 1000",
      "Don't record",
    ]);
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Don't record" }));
    expect(actions.setHistoryLimit).toHaveBeenCalledWith(0);
  });

  it("reveals the data folder with a platform label", async () => {
    await userEvent.click(screen.getByRole("button", { name: "Show in Finder" }));
    expect(actions.reveal).toHaveBeenCalled();
  });

  it("clears history after confirming", async () => {
    await userEvent.click(screen.getByRole("button", { name: "Clear history" }));
    const dialog = screen.getByRole("alertdialog", { name: "Clear history?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Clear history" }));
    expect(clear).toHaveBeenCalled();
  });

  it("resets only after typing the confirmation word", async () => {
    await userEvent.click(screen.getByRole("button", { name: "Reset all data" }));
    const dialog = screen.getByRole("alertdialog", { name: "Reset all data?" });
    const confirm = within(dialog).getByRole("button", { name: "Reset all data" });
    expect(confirm).toHaveProperty("disabled", true);
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Confirmation" }), "rese");
    expect(confirm).toHaveProperty("disabled", true);
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Confirmation" }), "t");
    expect(confirm).toHaveProperty("disabled", false);
    await userEvent.click(confirm);
    expect(actions.reset).toHaveBeenCalled();
  });

  it("shows the store error", () => {
    cleanup();
    useDataStore.setState({
      error: { code: "io", message: "The data folder could not be shown." },
    });
    render(<DataPage />);
    expect(screen.getByRole("alert").textContent).toBe("The data folder could not be shown.");
  });
});
