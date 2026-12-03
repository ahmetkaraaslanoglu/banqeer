import {
  Globe,
  HistoryIcon,
  Library,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Tooltip } from "radix-ui";

import { cn } from "@/lib/utils";

import { useUiSettingsStore } from "@/features/settings/ui-store";

import { SECTIONS, useNavigationStore, type SectionId } from "./navigation";
import { useEffectiveTheme } from "./theme";

const ICONS: Record<SectionId, LucideIcon> = {
  collections: Library,
  environments: Globe,
  history: HistoryIcon,
  settings: Settings,
};

/** Narrow icon bar that switches the sidebar between sections. */
export function ActivityBar() {
  const section = useNavigationStore((state) => state.section);
  const sidebarOpen = useNavigationStore((state) => state.sidebarOpen);
  const select = useNavigationStore((state) => state.select);
  const toggleSidebar = useNavigationStore((state) => state.toggleSidebar);
  const setTheme = useUiSettingsStore((state) => state.setTheme);
  const dark = useEffectiveTheme() === "dark";
  const ThemeIcon = dark ? Sun : Moon;
  const main = SECTIONS.filter((entry) => entry.id !== "settings");
  const bottom = SECTIONS.filter((entry) => entry.id === "settings");

  const item = (entry: (typeof SECTIONS)[number]) => {
    const Icon = ICONS[entry.id];
    return (
      <BarButton
        key={entry.id}
        label={entry.label}
        pressed={sidebarOpen && entry.id === section}
        onClick={() => {
          select(entry.id);
        }}
      >
        <Icon aria-hidden className="size-[18px]" strokeWidth={1.75} />
      </BarButton>
    );
  };
  const ToggleIcon = sidebarOpen ? PanelLeftClose : PanelLeftOpen;

  return (
    <Tooltip.Provider delayDuration={300}>
      <nav
        aria-label="Sections"
        className="flex w-12 shrink-0 flex-col items-center gap-1 border-r bg-sidebar py-2"
      >
        <BarButton label={sidebarOpen ? "Hide sidebar" : "Show sidebar"} onClick={toggleSidebar}>
          <ToggleIcon aria-hidden className="size-[18px]" strokeWidth={1.75} />
        </BarButton>
        <div aria-hidden className="my-1 h-px w-6 bg-border" />
        {main.map(item)}
        <div className="mt-auto flex flex-col gap-1">
          <BarButton
            label={dark ? "Switch to light theme" : "Switch to dark theme"}
            onClick={() => void setTheme(dark ? "light" : "dark")}
          >
            <ThemeIcon aria-hidden className="size-[18px]" strokeWidth={1.75} />
          </BarButton>
          {bottom.map(item)}
        </div>
      </nav>
    </Tooltip.Provider>
  );
}

type BarButtonProps = {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
};

/** An icon button with its name in a tooltip. */
function BarButton({ label, pressed, onClick, children }: BarButtonProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
          className={cn(
            "relative flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50",
            pressed && "bg-foreground/[0.07] text-foreground",
          )}
        >
          {children}
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side="right"
          sideOffset={6}
          className="z-50 rounded-md bg-foreground px-2 py-1 text-xs text-background shadow-md"
        >
          {label}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
