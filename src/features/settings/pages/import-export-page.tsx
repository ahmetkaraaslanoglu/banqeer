import { Download, Upload } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { SelectMenu } from "@/components/ui/select-menu";
import { useCollectionsStore } from "@/features/collections/store";
import { openApiFiles } from "@/features/import-export/openapi-files";
import { postmanFiles } from "@/features/import-export/postman-files";

import { SettingRow, SettingsCard, SettingsPage } from "../settings-layout";

type Run = (action: () => Promise<void>) => void;

function ImportButton({ busy, onImport }: { busy: boolean; onImport: () => void }) {
  return (
    <Button variant="outline" size="sm" disabled={busy} onClick={onImport}>
      <Download aria-hidden />
      Import…
    </Button>
  );
}

/** A collection picker (first collection by default) and an Export button. */
function ExportControl({
  label,
  busy,
  onExport,
}: {
  label: string;
  busy: boolean;
  onExport: (collectionId: string) => void;
}) {
  const collections = useCollectionsStore((state) => state.collections);
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = collections.find((entry) => entry.id === chosen) ?? collections[0];
  if (!selected) {
    return <span className="text-xs text-muted-foreground">No collections yet</span>;
  }
  return (
    <div className="flex items-center gap-2">
      <SelectMenu
        label={label}
        value={selected.id}
        options={collections.map((entry) => ({ value: entry.id, label: entry.name }))}
        onChange={setChosen}
        disabled={busy}
        className="max-w-48"
      />
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => {
          onExport(selected.id);
        }}
      >
        <Upload aria-hidden />
        Export…
      </Button>
    </div>
  );
}

/**
 * Settings → Import & export: other tools' formats, kept out of the main
 * workflow (ADR-0018, ADR-0019). banqeer's own collection files stay in the
 * Collections menus.
 */
export function ImportExportPage() {
  const [busy, setBusy] = useState(false);
  const run: Run = (action) => {
    setBusy(true);
    void action().finally(() => {
      setBusy(false);
    });
  };

  return (
    <SettingsPage
      title="Import & export"
      description="Move collections between banqeer and other API tools."
    >
      <SettingsCard title="Postman">
        <SettingRow
          label="Import a Postman collection"
          description="A Collection v2.1 file (.json), with descriptions and saved responses. Scripts and other parts banqeer doesn't support are skipped and listed."
          control={
            <ImportButton
              busy={busy}
              onImport={() => {
                run(() => postmanFiles.importFile());
              }}
            />
          }
        />
        <SettingRow
          label="Export as a Postman collection"
          description="Writes a Collection v2.1 file. Auth values such as tokens are included as stored."
          control={
            <ExportControl
              label="Collection to export for Postman"
              busy={busy}
              onExport={(id) => {
                run(() => postmanFiles.exportFile(id));
              }}
            />
          }
        />
      </SettingsCard>

      <SettingsCard title="OpenAPI">
        <SettingRow
          label="Import an OpenAPI file"
          description="OpenAPI 3.0 or 3.1, YAML or JSON. Creates a collection grouped by tag and an environment with the server as baseUrl."
          control={
            <ImportButton
              busy={busy}
              onImport={() => {
                run(() => openApiFiles.importFile());
              }}
            />
          }
        />
        <SettingRow
          label="Export as OpenAPI"
          description="Writes an OpenAPI 3.0.3 file (.yaml or .json). Tokens and passwords are never written."
          control={
            <ExportControl
              label="Collection to export as OpenAPI"
              busy={busy}
              onExport={(id) => {
                run(() => openApiFiles.exportFile(id));
              }}
            />
          }
        />
      </SettingsCard>
    </SettingsPage>
  );
}
