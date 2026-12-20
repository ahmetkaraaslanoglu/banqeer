import type { JSX } from "react";

import { useNavigationStore, type SettingsPageId } from "@/app/navigation";

import { AboutPage } from "./pages/about-page";
import { AppearancePage } from "./pages/appearance-page";
import { DataPage } from "./pages/data-page";
import { EditorPage } from "./pages/editor-page";
import { GeneralPage } from "./pages/general-page";
import { ImportExportPage } from "./pages/import-export-page";
import { ShortcutsPage } from "./pages/shortcuts-page";
import { WorkspacesPage } from "./pages/workspaces-page";

const PAGES: Record<SettingsPageId, () => JSX.Element> = {
  general: GeneralPage,
  editor: EditorPage,
  appearance: AppearancePage,
  workspaces: WorkspacesPage,
  data: DataPage,
  "import-export": ImportExportPage,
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
