import { Download, Upload } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { SelectMenu } from "@/components/ui/select-menu";
import { useCollectionsStore } from "@/features/collections/store";
import { postmanFiles } from "@/features/import-export/postman-files";

import { SettingRow, SettingsCard, SettingsPage } from "../settings-layout";

/**
 * Settings → Import & export: other tools' formats, kept out of the main
 * workflow (ADR-0018). banqeer's own collection files stay in the
 * Collections menus.
 */
export function ImportExportPage() {
  const collections = useCollectionsStore((state) => state.collections);
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = collections.find((entry) => entry.id === chosen) ?? collections[0];

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsPage
      title="Import & export"
      description="Move collections between banqeer and other API tools."
    >
      <SettingsCard title="Postman">
        <SettingRow
          label="Import a Postman collection"
          description="A Collection v2.1 file (.json). Scripts, examples, and other parts banqeer doesn't support are skipped and listed."
          control={
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void run(() => postmanFiles.importFile())}
            >
              <Download aria-hidden />
              Import…
            </Button>
          }
        />
        <SettingRow
          label="Export as a Postman collection"
          description="Writes a Collection v2.1 file. Auth values such as tokens are included as stored."
          control={
            collections.length === 0 ? (
              <span className="text-xs text-muted-foreground">No collections yet</span>
            ) : (
              <div className="flex items-center gap-2">
                <SelectMenu
                  label="Collection to export"
                  value={selected?.id ?? ""}
                  options={collections.map((entry) => ({ value: entry.id, label: entry.name }))}
                  onChange={setChosen}
                  disabled={busy}
                  className="max-w-48"
                />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy || !selected}
                  onClick={() => {
                    if (selected) void run(() => postmanFiles.exportFile(selected.id));
                  }}
                >
                  <Upload aria-hidden />
                  Export…
                </Button>
              </div>
            )
          }
        />
      </SettingsCard>
    </SettingsPage>
  );
}
