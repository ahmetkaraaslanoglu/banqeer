import { useEffect, useState } from "react";

import { useUiSettingsStore } from "@/features/settings/ui-store";
import type { Theme } from "@/lib/ipc/schemas/settings";

export type EffectiveTheme = "light" | "dark";

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** The theme to show: an explicit choice, or the system's for `system`. */
export function resolveTheme(theme: Theme, prefersDark: boolean): EffectiveTheme {
  if (theme === "system") return prefersDark ? "dark" : "light";
  return theme;
}

/** Puts the theme on `<html>`: the `dark` class and `color-scheme`. */
export function applyTheme(effective: EffectiveTheme, root = document.documentElement): void {
  root.classList.toggle("dark", effective === "dark");
  root.style.colorScheme = effective;
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches;
}

/**
 * Before the first render: Rust already set the window theme from the
 * stored choice, so `prefers-color-scheme` reflects it (ADR-0013).
 */
export function applyInitialTheme(): void {
  applyTheme(systemPrefersDark() ? "dark" : "light");
}

/** Follows `prefers-color-scheme`; `false` where `matchMedia` is missing. */
function usePrefersDark(): boolean {
  const [prefersDark, setPrefersDark] = useState(systemPrefersDark);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(DARK_QUERY);
    const onChange = () => {
      setPrefersDark(query.matches);
    };
    onChange();
    query.addEventListener("change", onChange);
    return () => {
      query.removeEventListener("change", onChange);
    };
  }, []);
  return prefersDark;
}

/** Keeps `<html>` in sync with the stored theme and, for `system`, the OS. */
export function useThemeSync(): EffectiveTheme {
  const theme = useUiSettingsStore((state) => state.uiSettings.theme);
  const prefersDark = usePrefersDark();
  const effective = resolveTheme(theme, prefersDark);
  useEffect(() => {
    applyTheme(effective);
  }, [effective]);
  return effective;
}

/** The theme currently shown (for icons and labels). */
export function useEffectiveTheme(): EffectiveTheme {
  const theme = useUiSettingsStore((state) => state.uiSettings.theme);
  return resolveTheme(theme, usePrefersDark());
}
