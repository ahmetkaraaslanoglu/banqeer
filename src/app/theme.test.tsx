import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useUiSettingsStore } from "@/features/settings/ui-store";

import { applyInitialTheme, applyTheme, resolveTheme, useThemeSync } from "./theme";
import { DEFAULT_EDITOR_SETTINGS } from "@/lib/ipc/schemas/settings";

type Listener = () => void;

/** A controllable `matchMedia` for `(prefers-color-scheme: dark)`. */
function mockSystem(dark: boolean) {
  const listeners = new Set<Listener>();
  const query = {
    matches: dark,
    addEventListener: (_: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_: string, listener: Listener) => listeners.delete(listener),
  };
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => query),
  );
  return {
    set(next: boolean) {
      query.matches = next;
      for (const listener of listeners) listener();
    },
  };
}

const root = document.documentElement;

describe("theme", () => {
  beforeEach(() => {
    root.classList.remove("dark");
    root.style.colorScheme = "";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resolves explicit and system themes", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });

  it("applies the class and color-scheme", () => {
    applyTheme("dark");
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.style.colorScheme).toBe("dark");
    applyTheme("light");
    expect(root.classList.contains("dark")).toBe(false);
    expect(root.style.colorScheme).toBe("light");
  });

  it("applies the initial theme from prefers-color-scheme", () => {
    mockSystem(true);
    applyInitialTheme();
    expect(root.classList.contains("dark")).toBe(true);
  });

  it("follows system changes only for the system theme", () => {
    const system = mockSystem(false);
    useUiSettingsStore.setState({
      uiSettings: { theme: "system", editor: DEFAULT_EDITOR_SETTINGS },
    });
    const { result } = renderHook(() => useThemeSync());
    expect(result.current).toBe("light");

    act(() => {
      system.set(true);
    });
    expect(result.current).toBe("dark");
    expect(root.classList.contains("dark")).toBe(true);

    act(() => {
      useUiSettingsStore.setState({
        uiSettings: { theme: "light", editor: DEFAULT_EDITOR_SETTINGS },
      });
    });
    expect(root.classList.contains("dark")).toBe(false);
    act(() => {
      system.set(false);
      system.set(true);
    });
    expect(result.current).toBe("light");
    expect(root.classList.contains("dark")).toBe(false);
  });
});
