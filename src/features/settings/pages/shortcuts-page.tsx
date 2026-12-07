import { KeyCombo } from "@/components/ui/kbd";

import { SettingsCard, SettingsPage } from "../settings-layout";
import { shortcutGroups } from "../shortcut-list";

export function ShortcutsPage() {
  return (
    <SettingsPage title="Shortcuts" description="Keyboard shortcuts you can use in Banqeer.">
      {shortcutGroups().map((group) => (
        <SettingsCard key={group.title} title={group.title}>
          {group.entries.map((entry) => (
            <div
              key={entry.action}
              role="group"
              aria-label={entry.action}
              className="flex items-center justify-between gap-6 px-4 py-2.5"
            >
              <div className="flex min-w-0 flex-col">
                <span className="text-sm">{entry.action}</span>
                {entry.note && <span className="text-xs text-muted-foreground">{entry.note}</span>}
              </div>
              <KeyCombo keys={entry.keys} className="shrink-0" />
            </div>
          ))}
        </SettingsCard>
      ))}
    </SettingsPage>
  );
}
