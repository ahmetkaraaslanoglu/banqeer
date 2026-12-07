import type { JSX } from "react";

import { useNavigationStore, type SettingsPageId } from "@/app/navigation";

import { AboutPage } from "./pages/about-page";
import { AppearancePage } from "./pages/appearance-page";
import { GeneralPage } from "./pages/general-page";
import { ShortcutsPage } from "./pages/shortcuts-page";

const PAGES: Record<SettingsPageId, () => JSX.Element> = {
  general: GeneralPage,
  appearance: AppearancePage,
  shortcuts: ShortcutsPage,
  about: AboutPage,
};

/** The main area while a settings page is open. */
export function SettingsView() {
  const page = useNavigationStore((state) => state.settingsPage);
  const Page = PAGES[page];
  return (
    <section aria-label="Settings" className="flex min-h-0 flex-1 flex-col">
      <Page />
    </section>
  );
}
