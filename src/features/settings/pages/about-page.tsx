import { ShieldCheck } from "lucide-react";

import { useAppInfo } from "@/app/use-app-info";

import { SettingRow, SettingsCard, SettingsPage } from "../settings-layout";

export function AboutPage() {
  const info = useAppInfo();
  return (
    <SettingsPage title="About" description="A lightweight, local-first desktop API client.">
      <SettingsCard title="Application">
        <SettingRow
          label="Version"
          control={
            <span data-testid="about-version" className="font-mono text-sm">
              {info ? `${info.name} ${info.version}` : "…"}
            </span>
          }
        />
        <SettingRow label="License" control={<span className="text-sm">MIT</span>} />
        <SettingRow
          label="Built with"
          control={<span className="text-sm text-muted-foreground">Tauri · React · Rust</span>}
        />
      </SettingsCard>
      <SettingsCard title="Privacy">
        <div className="flex items-start gap-3 px-4 py-3">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-500" />
          <p className="text-sm">
            Your data stays on this device. Banqeer has no account, no telemetry, and no cloud sync;
            requests go only to the servers you send them to.
          </p>
        </div>
      </SettingsCard>
    </SettingsPage>
  );
}
