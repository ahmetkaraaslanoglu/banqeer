import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_EDITOR_SETTINGS, type EditorSettings } from "@/lib/ipc/schemas/settings";

import { useUiSettingsStore } from "../ui-store";
import { EditorPage } from "./editor-page";

vi.mock("@/lib/ipc/commands/settings", () => ({}));

let setEditor: ReturnType<typeof vi.fn<(patch: Partial<EditorSettings>) => Promise<void>>>;

describe("EditorPage", () => {
  beforeEach(() => {
    setEditor = vi.fn(() => Promise.resolve());
    useUiSettingsStore.setState({
      uiSettings: { theme: "system", editor: DEFAULT_EDITOR_SETTINGS },
      error: null,
      setEditor,
    });
    render(<EditorPage />);
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the current values in one row each", () => {
    expect(screen.getByRole("button", { name: "Font size" }).textContent).toBe("12 px");
    expect(screen.getByRole("button", { name: "Tab width" }).textContent).toBe("2 spaces");
    for (const [name, checked] of [
      ["Wrap long lines", "false"],
      ["Pretty-print JSON responses", "true"],
      ["Auto-close brackets and quotes", "true"],
    ] as const) {
      expect(screen.getByRole("switch", { name }).getAttribute("aria-checked")).toBe(checked);
    }
  });

  it("changes font size and tab width from selects", async () => {
    await userEvent.click(screen.getByRole("button", { name: "Font size" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "16 px" }));
    expect(setEditor).toHaveBeenCalledWith({ fontSize: 16 });
    await userEvent.click(screen.getByRole("button", { name: "Tab width" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "4 spaces" }));
    expect(setEditor).toHaveBeenCalledWith({ tabSize: 4 });
  });

  it("toggles the switches", async () => {
    await userEvent.click(screen.getByRole("switch", { name: "Wrap long lines" }));
    expect(setEditor).toHaveBeenCalledWith({ wordWrap: true });
    await userEvent.click(screen.getByRole("switch", { name: "Pretty-print JSON responses" }));
    expect(setEditor).toHaveBeenCalledWith({ autoPretty: false });
    await userEvent.click(screen.getByRole("switch", { name: "Auto-close brackets and quotes" }));
    expect(setEditor).toHaveBeenCalledWith({ autoCloseBrackets: false });
  });
});
