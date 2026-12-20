import {
  ArrowLeftRight,
  Briefcase,
  Code,
  Database,
  Info,
  Keyboard,
  Palette,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";

import { SETTINGS_PAGES, useNavigationStore, type SettingsPageId } from "@/app/navigation";
import { cn } from "@/lib/utils";

const ICONS: Record<SettingsPageId, LucideIcon> = {
  general: SlidersHorizontal,
  editor: Code,
  appearance: Palette,
  workspaces: Briefcase,
  data: Database,
  "import-export": ArrowLeftRight,
  shortcuts: Keyboard,
  about: Info,
};

/** The Settings section of the sidebar: the list of settings pages. */
export function SettingsNav() {
  const page = useNavigationStore((state) => state.settingsPage);
  const mainView = useNavigationStore((state) => state.mainView);
  const openSettings = useNavigationStore((state) => state.openSettings);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <h2 className="px-3 pt-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        Settings
      </h2>
      <nav aria-label="Settings pages" className="mt-1 flex flex-col gap-0.5 px-1.5">
        {SETTINGS_PAGES.map((entry) => {
          const Icon = ICONS[entry.id];
          const current = mainView === "settings" && page === entry.id;
          return (
            <button
              key={entry.id}
              type="button"
              aria-current={current ? "page" : undefined}
              onClick={() => {
                openSettings(entry.id);
              }}
              className={cn(
                "flex h-7 items-center gap-2 rounded-md px-2 text-left text-xs outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring/50",
                current && "bg-foreground/10 font-medium hover:bg-foreground/10",
              )}
            >
              <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              {entry.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
