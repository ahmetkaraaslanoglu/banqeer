/** Whether the app runs on macOS (for shortcut labels only). */
export function isMac(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
}

/** A shortcut label with the platform's modifier: "⌘S" on macOS, "Ctrl+S" elsewhere. */
export function shortcut(key: string): string {
  return isMac() ? `⌘${key}` : `Ctrl+${key}`;
}

/** The Enter key's label: "↵" on macOS, "Enter" on Windows and Linux. */
export function enterKey(): string {
  return isMac() ? "↵" : "Enter";
}

/** The modifier key's label: "⌘" on macOS, "Ctrl" on Windows and Linux. */
export function modKey(): string {
  return isMac() ? "⌘" : "Ctrl";
}
