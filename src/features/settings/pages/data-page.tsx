import { FolderOpen } from "lucide-react";
import { useEffect, useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { SelectMenu } from "@/components/ui/select-menu";
import { useHistoryStore } from "@/features/history/store";
import type { DataSettings } from "@/lib/ipc/schemas/settings";
import { platform } from "@/lib/utils/shortcut";

import { useDataStore } from "../data-store";
import { SettingRow, SettingsCard, SettingsPage } from "../settings-layout";

const HISTORY_OPTIONS = [
  { value: "100", label: "Keep last 100" },
  { value: "500", label: "Keep last 500" },
  { value: "1000", label: "Keep last 1000" },
  { value: "0", label: "Don't record" },
] as const;

/** The confirmation word for Reset all data. */
export const RESET_WORD = "reset";

function revealLabel(): string {
  switch (platform()) {
    case "mac":
      return "Show in Finder";
    case "windows":
      return "Show in Explorer";
    case "linux":
      return "Show in file manager";
  }
}

export function DataPage() {
  const settings = useDataStore((state) => state.settings);
  const dataDir = useDataStore((state) => state.dataDir);
  const busy = useDataStore((state) => state.busy);
  const error = useDataStore((state) => state.error);
  const load = useDataStore((state) => state.load);
  const setHistoryLimit = useDataStore((state) => state.setHistoryLimit);
  const reveal = useDataStore((state) => state.reveal);
  const reset = useDataStore((state) => state.reset);
  const clearHistory = useHistoryStore((state) => state.clear);
  const [dialog, setDialog] = useState<"clear" | "reset" | null>(null);
  const [typed, setTyped] = useState("");

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <SettingsPage title="Data" description="Everything Banqeer stores lives on this device.">
      <SettingsCard title="History">
        <SettingRow
          label="Request history"
          description="Lowering the limit deletes the oldest entries. Don't record keeps existing entries until you clear them."
          control={
            <SelectMenu
              label="History limit"
              value={
                String(settings?.historyLimit ?? 500) as (typeof HISTORY_OPTIONS)[number]["value"]
              }
              options={HISTORY_OPTIONS}
              disabled={!settings || busy}
              onChange={(value) =>
                void setHistoryLimit(Number(value) as DataSettings["historyLimit"])
              }
              className="min-w-40"
            />
          }
        />
        <SettingRow
          label="Clear history"
          description="Delete every recorded request and response."
          control={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDialog("clear");
              }}
            >
              Clear history
            </Button>
          }
        />
      </SettingsCard>

      <SettingsCard title="Storage">
        <SettingRow
          label="Data folder"
          description={
            <Hint content={dataDir} whenTruncated>
              <span data-testid="data-dir" className="block truncate font-mono">
                {dataDir ?? "…"}
              </span>
            </Hint>
          }
          control={
            <Button variant="outline" size="sm" disabled={!dataDir} onClick={() => void reveal()}>
              <FolderOpen aria-hidden />
              {revealLabel()}
            </Button>
          }
        />
      </SettingsCard>

      <SettingsCard title="Danger zone">
        <SettingRow
          label="Reset all data"
          description="Delete every collection, environment, history entry, and open tab. Settings are kept."
          control={
            <Button
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => {
                setTyped("");
                setDialog("reset");
              }}
            >
              Reset all data
            </Button>
          }
        />
      </SettingsCard>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error.message}
        </p>
      )}

      <AlertDialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
      >
        <AlertDialogContent>
          {dialog === "clear" ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Clear history?</AlertDialogTitle>
                <AlertDialogDescription>
                  Every recorded request and response is deleted. This cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => void clearHistory()}>
                  Clear history
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          ) : (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Reset all data?</AlertDialogTitle>
                <AlertDialogDescription>
                  Every collection, environment, history entry, and open tab is deleted. Settings
                  are kept. This cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <label className="flex flex-col gap-1.5 text-sm">
                <span>
                  Type <span className="font-mono font-semibold">{RESET_WORD}</span> to confirm.
                </span>
                <input
                  aria-label="Confirmation"
                  value={typed}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => {
                    setTyped(event.target.value);
                  }}
                  className="h-8 rounded-md border bg-muted/40 px-2.5 font-mono text-sm outline-none focus:border-ring focus:bg-background"
                />
              </label>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  disabled={typed.trim().toLowerCase() !== RESET_WORD}
                  onClick={() => void reset()}
                >
                  Reset all data
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </SettingsPage>
  );
}
