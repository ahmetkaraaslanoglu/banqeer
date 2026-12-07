import { Monitor, Moon, Sun } from "lucide-react";

import { SelectMenu, type SelectOption } from "@/components/ui/select-menu";
import type { Theme } from "@/lib/ipc/schemas/settings";

import { SettingRow, SettingsCard } from "./settings-layout";
import { useUiSettingsStore } from "./ui-store";

const OPTIONS: SelectOption<Theme>[] = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

/** The Theme card of the Appearance page: one row with a select. */
export function Appearance() {
  const theme = useUiSettingsStore((state) => state.uiSettings.theme);
  const setTheme = useUiSettingsStore((state) => state.setTheme);
  const error = useUiSettingsStore((state) => state.error);

  return (
    <SettingsCard title="Theme">
      <SettingRow
        label="Color theme"
        description={
          theme === "system"
            ? "Follows your system appearance."
            : "Switch quickly with the sun / moon button in the left bar."
        }
        control={
          <SelectMenu
            label="Theme"
            value={theme}
            options={OPTIONS}
            onChange={(value) => void setTheme(value)}
          />
        }
      >
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error.message}
          </p>
        )}
      </SettingRow>
    </SettingsCard>
  );
}
