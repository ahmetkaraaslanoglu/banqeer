import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Appearance } from "./appearance";
import { useUiSettingsStore } from "./ui-store";
import { DEFAULT_EDITOR_SETTINGS } from "@/lib/ipc/schemas/settings";

const setTheme = vi.fn(() => Promise.resolve());

describe("Appearance", () => {
  beforeEach(() => {
    setTheme.mockClear();
    useUiSettingsStore.setState({
      uiSettings: { theme: "system", editor: DEFAULT_EDITOR_SETTINGS },
      error: null,
      setTheme,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the current theme in one select with the three choices", async () => {
    render(<Appearance />);
    const select = screen.getByRole("button", { name: "Theme" });
    expect(select.textContent).toBe("System");
    expect(screen.getByText("Follows your system appearance.")).toBeDefined();
    await userEvent.click(select);
    const items = screen.getAllByRole("menuitemradio");
    expect(items.map((item) => item.textContent)).toEqual(["System", "Light", "Dark"]);
    expect(items[0]?.getAttribute("aria-checked")).toBe("true");
  });

  it("sets the chosen theme", async () => {
    render(<Appearance />);
    await userEvent.click(screen.getByRole("button", { name: "Theme" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Dark" }));
    expect(setTheme).toHaveBeenCalledWith("dark");
  });

  it("shows a storing error", () => {
    useUiSettingsStore.setState({ error: { code: "database", message: "Could not save." } });
    render(<Appearance />);
    expect(screen.getByRole("alert").textContent).toBe("Could not save.");
  });
});
