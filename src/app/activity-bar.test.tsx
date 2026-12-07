import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useUiSettingsStore } from "@/features/settings/ui-store";

import { ActivityBar } from "./activity-bar";
import { useNavigationStore } from "./navigation";
import { DEFAULT_EDITOR_SETTINGS } from "@/lib/ipc/schemas/settings";

const setTheme = vi.fn(() => Promise.resolve());

function pressed(name: string) {
  return screen.getByRole("button", { name }).getAttribute("aria-pressed");
}

describe("ActivityBar", () => {
  beforeEach(() => {
    useNavigationStore.setState({ section: "collections", sidebarOpen: true });
    useUiSettingsStore.setState({
      uiSettings: { theme: "light", editor: DEFAULT_EDITOR_SETTINGS },
      setTheme,
    });
    setTheme.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it("lists the sections with Collections active", () => {
    render(<ActivityBar />);
    const nav = screen.getByRole("navigation", { name: "Sections" });
    expect(nav).toBeDefined();
    expect(
      screen.getAllByRole("button").map((button) => button.getAttribute("aria-label")),
    ).toEqual([
      "Hide sidebar",
      "Collections",
      "Environments",
      "History",
      "Switch to dark theme",
      "Settings",
    ]);
    expect(pressed("Collections")).toBe("true");
    expect(pressed("History")).toBe("false");
  });

  it("switches the section; clicking the active one keeps the sidebar open", async () => {
    render(<ActivityBar />);
    await userEvent.click(screen.getByRole("button", { name: "Environments" }));
    expect(useNavigationStore.getState()).toMatchObject({
      section: "environments",
      sidebarOpen: true,
    });
    expect(pressed("Environments")).toBe("true");

    await userEvent.click(screen.getByRole("button", { name: "Environments" }));
    expect(useNavigationStore.getState().sidebarOpen).toBe(true);
  });

  it("hides and shows the sidebar with the toggle", async () => {
    render(<ActivityBar />);
    await userEvent.click(screen.getByRole("button", { name: "Hide sidebar" }));
    expect(useNavigationStore.getState().sidebarOpen).toBe(false);
    expect(pressed("Collections")).toBe("false");

    await userEvent.click(screen.getByRole("button", { name: "Show sidebar" }));
    expect(useNavigationStore.getState().sidebarOpen).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Hide sidebar" }));
    await userEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(useNavigationStore.getState()).toMatchObject({ section: "settings", sidebarOpen: true });
  });

  it("shows the name in a tooltip on hover", async () => {
    render(<ActivityBar />);
    await userEvent.hover(screen.getByRole("button", { name: "History" }));
    expect((await screen.findByRole("tooltip")).textContent).toBe("History");
  });

  it("switches to the opposite of the shown theme", async () => {
    render(<ActivityBar />);
    await userEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    expect(setTheme).toHaveBeenCalledWith("dark");
    cleanup();

    useUiSettingsStore.setState({ uiSettings: { theme: "dark", editor: DEFAULT_EDITOR_SETTINGS } });
    render(<ActivityBar />);
    await userEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));
    expect(setTheme).toHaveBeenLastCalledWith("light");
  });
});
