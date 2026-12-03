import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";

import type { Theme } from "@/lib/ipc/schemas/settings";
import { cn } from "@/lib/utils";

import { useUiSettingsStore } from "./ui-store";

const OPTIONS: { value: Theme; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

/** The Appearance group of the Settings section: Light / Dark / System. */
export function Appearance() {
  const theme = useUiSettingsStore((state) => state.uiSettings.theme);
  const setTheme = useUiSettingsStore((state) => state.setTheme);
  const error = useUiSettingsStore((state) => state.error);

  return (
    <section aria-labelledby="appearance-heading" className="flex flex-col gap-2 px-3 py-2">
      <h3 id="appearance-heading" className="text-xs font-medium text-foreground">
        Appearance
      </h3>
      <div
        role="radiogroup"
        aria-label="Theme"
        className="grid grid-cols-3 gap-0.5 rounded-md border bg-muted/50 p-0.5"
      >
        {OPTIONS.map(({ value, label, icon: Icon }) => {
          const checked = theme === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => void setTheme(value)}
              className={cn(
                "flex h-7 items-center justify-center gap-1.5 rounded-[5px] text-xs transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                checked
                  ? "bg-background font-medium text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon aria-hidden className="size-3.5" />
              {label}
            </button>
          );
        })}
      </div>
      {theme === "system" && (
        <p className="text-xs text-muted-foreground">Follows your system appearance.</p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error.message}
        </p>
      )}
    </section>
  );
}
