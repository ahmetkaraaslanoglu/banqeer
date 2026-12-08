import { useEffect } from "react";

import { useTabsStore } from "@/features/tabs/store";

import { useSaveAs } from "./tree-state";

/**
 * Saves a linked tab in place, or opens Save as for a scratch tab.
 * `afterSave` runs once the tab is saved (now, or after the dialog).
 */
export async function saveOrAsk(tabId: string, afterSave?: () => void): Promise<void> {
  const tabs = useTabsStore.getState();
  const tab = tabs.tabs.find((entry) => entry.id === tabId);
  if (!tab) return;
  if (tab.requestId === null) {
    useSaveAs.getState().open(tabId, afterSave);
    return;
  }
  const saved = await tabs.saveTab(tabId);
  if (saved) afterSave?.();
}

/** Cmd/Ctrl+S saves the active tab. */
export function useSaveShortcut(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "s" || !(event.metaKey || event.ctrlKey)) return;
      if (event.shiftKey || event.altKey) return;
      event.preventDefault();
      const { activeTabId } = useTabsStore.getState();
      if (activeTabId !== null) void saveOrAsk(activeTabId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);
}
