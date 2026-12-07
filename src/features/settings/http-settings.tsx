import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useId, useState } from "react";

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
import { Switch } from "@/components/ui/switch";
import type { HttpSettings as Settings } from "@/lib/ipc/schemas/settings";
import { cn } from "@/lib/utils";

import { SettingRow, SettingsCard } from "./settings-layout";
import { useSettingsStore } from "./store";
import { MAX_TIMEOUT_SECONDS, parseTimeoutSeconds } from "./timeout";

const PRESETS = [
  { seconds: 0, label: "No limit" },
  { seconds: 5, label: "5 seconds" },
  { seconds: 10, label: "10 seconds" },
  { seconds: 30, label: "30 seconds" },
  { seconds: 60, label: "1 minute" },
  { seconds: 120, label: "2 minutes" },
  { seconds: 300, label: "5 minutes" },
] as const;

/** The "HTTP requests" card of the General page: timeout, redirects, TLS. */
export function HttpSettings() {
  const settings = useSettingsStore((state) => state.settings);
  const update = useSettingsStore((state) => state.update);
  const error = useSettingsStore((state) => state.error);
  const [confirmingTls, setConfirmingTls] = useState(false);
  const redirectsId = useId();
  const tlsId = useId();

  const change = (patch: Partial<Settings>) => {
    if (settings) void update({ ...settings, ...patch });
  };

  return (
    <>
      <SettingsCard
        title="HTTP requests"
        description="Apply to every request you send. Saved as soon as you change them."
      >
        <SettingRow
          label="Request timeout"
          description="Stop waiting after this long. Pick a value or type seconds; 0 = no limit."
          control={
            settings ? (
              <TimeoutField
                key={settings.timeoutMs}
                timeoutMs={settings.timeoutMs}
                onChange={(timeoutMs) => {
                  change({ timeoutMs });
                }}
              />
            ) : null
          }
        />
        <SettingRow
          label="Follow redirects"
          description="Follow up to 10 redirects automatically."
          htmlFor={redirectsId}
          control={
            <Switch
              id={redirectsId}
              checked={settings?.followRedirects ?? false}
              disabled={!settings}
              onCheckedChange={(followRedirects) => {
                change({ followRedirects });
              }}
            />
          }
        />
        <SettingRow
          label="Verify TLS certificates"
          description="Reject servers with invalid or self-signed certificates. Turn off only for local or test servers."
          htmlFor={tlsId}
          control={
            <Switch
              id={tlsId}
              checked={settings?.verifyTls ?? true}
              disabled={!settings}
              onCheckedChange={(verifyTls) => {
                if (verifyTls) change({ verifyTls });
                else setConfirmingTls(true);
              }}
            />
          }
        />
      </SettingsCard>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error.message}
        </p>
      )}

      <AlertDialog open={confirmingTls} onOpenChange={setConfirmingTls}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Turn off certificate verification?</AlertDialogTitle>
            <AlertDialogDescription>
              Requests will accept any certificate, including forged ones. Only do this for local or
              test servers.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                change({ verifyTls: false });
              }}
            >
              Turn off
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

type TimeoutFieldProps = { timeoutMs: number; onChange: (timeoutMs: number) => void };

/**
 * A combo field: type whole seconds, or pick a preset from the menu.
 * Typed text is saved on Enter or blur; invalid text stays local.
 */
function TimeoutField({ timeoutMs, onChange }: TimeoutFieldProps) {
  const stored = Math.round(timeoutMs / 1000);
  const [text, setText] = useState(String(stored));
  const [invalid, setInvalid] = useState(false);

  const commit = () => {
    const seconds = parseTimeoutSeconds(text);
    if (seconds === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (seconds !== stored) onChange(seconds * 1000);
  };

  const pick = (seconds: number) => {
    setText(String(seconds));
    setInvalid(false);
    if (seconds !== stored) onChange(seconds * 1000);
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div
        className={cn(
          "flex h-8 w-28 items-stretch overflow-hidden rounded-md border bg-muted/40 has-[input:focus]:border-ring has-[input:focus]:bg-background",
          invalid && "border-destructive has-[input:focus]:border-destructive",
        )}
      >
        <input
          aria-label="Request timeout in seconds"
          aria-invalid={invalid}
          inputMode="numeric"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            }
          }}
          className="min-w-0 flex-1 bg-transparent pl-2.5 font-mono text-sm outline-none"
        />
        <span className="flex items-center pr-2 text-xs text-muted-foreground">
          {text.trim() === "0" ? "∞" : "s"}
        </span>
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger
            aria-label="Timeout presets"
            className="flex w-7 items-center justify-center border-l text-muted-foreground outline-none hover:bg-foreground/5 focus-visible:bg-foreground/10 data-[state=open]:bg-foreground/5"
          >
            <ChevronDown aria-hidden className="size-3.5" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={4}
              className="z-50 min-w-40 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
            >
              <DropdownMenu.RadioGroup
                value={String(stored)}
                onValueChange={(value) => {
                  pick(Number(value));
                }}
              >
                {PRESETS.map((preset) => (
                  <DropdownMenu.RadioItem
                    key={preset.seconds}
                    value={String(preset.seconds)}
                    className="flex h-8 cursor-default items-center justify-between gap-3 rounded-sm px-2 text-sm outline-none select-none data-[highlighted]:bg-accent"
                  >
                    {preset.label}
                    <DropdownMenu.ItemIndicator>
                      <Check aria-hidden className="size-3.5 text-muted-foreground" />
                    </DropdownMenu.ItemIndicator>
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
      {invalid && (
        <p className="text-xs text-destructive">Enter whole seconds (0–{MAX_TIMEOUT_SECONDS}).</p>
      )}
    </div>
  );
}
