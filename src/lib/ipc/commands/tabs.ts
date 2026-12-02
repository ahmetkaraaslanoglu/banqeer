import { z } from "zod";

import { invokeCommand } from "../client";
import { TabStateListSchema, type TabState } from "../schemas/tab";

/** `tabs_load`: the saved tab session, in order. */
export function loadTabs(): Promise<TabState[]> {
  return invokeCommand("tabs_load", undefined, TabStateListSchema);
}

/** `tabs_save`: replace the saved tab session. */
export async function saveTabs(tabs: TabState[]): Promise<void> {
  await invokeCommand("tabs_save", { tabs }, z.null());
}
