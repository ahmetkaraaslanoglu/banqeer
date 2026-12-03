import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Appearance } from "./appearance";
import { useUiSettingsStore } from "./ui-store";

const setTheme = vi.fn(() => Promise.resolve());

describe("Appearance", () => {
  beforeEach(() => {
    setTheme.mockClear();
    useUiSettingsStore.setState({ uiSettings: { theme: "system" }, error: null, setTheme });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the three choices with the current one checked", () => {
    render(<Appearance />);
    const group = screen.getByRole("radiogroup", { name: "Theme" });
    expect(group).toBeDefined();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((radio) => radio.textContent)).toEqual(["Light", "Dark", "System"]);
    expect(screen.getByRole("radio", { name: "System" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Follows your system appearance.")).toBeDefined();
  });

  it("sets the chosen theme", async () => {
    render(<Appearance />);
    await userEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(setTheme).toHaveBeenCalledWith("dark");
  });

  it("shows a storing error", () => {
    useUiSettingsStore.setState({ error: { code: "database", message: "Could not save." } });
    render(<Appearance />);
    expect(screen.getByRole("alert").textContent).toBe("Could not save.");
  });
});
