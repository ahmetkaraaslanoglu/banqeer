import { ExternalLink, ShieldCheck } from "lucide-react";

import { useAppInfo } from "@/app/use-app-info";
import { BanqeerMark } from "@/components/brand/banqeer-mark";
import { Button } from "@/components/ui/button";
import { openAppLink } from "@/lib/ipc/commands/app";
import type { AppLink } from "@/lib/ipc/schemas/app";
import { toast } from "@/lib/toast";

import { SettingRow, SettingsCard, SettingsPage } from "../settings-layout";

function open(link: AppLink) {
  openAppLink(link).catch((error: unknown) => {
    toast.error("Couldn't open the page", error instanceof Error ? error.message : null);
  });
}

function LinkButton({ link, children }: { link: AppLink; children: string }) {
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        open(link);
      }}
    >
      {children}
      <ExternalLink aria-hidden />
    </Button>
  );
}

export function AboutPage() {
  const info = useAppInfo();
  return (
    <SettingsPage title="About" description="A lightweight, local-first desktop API client.">
      <div className="flex items-center gap-4">
        {/* The app icon: the mark on its dark tile in both themes. */}
        <div className="flex size-14 shrink-0 items-center justify-center rounded-[14px] bg-[#0A0A0A] text-white ring-1 ring-white/10">
          <BanqeerMark className="h-8" />
        </div>
        <div className="flex flex-col gap-0.5">
          <p className="text-base font-semibold">Banqeer</p>
          <p
            data-testid="about-version"
            className="font-mono text-xs text-muted-foreground select-text"
          >
            {info ? `Version ${info.version}` : "…"}
          </p>
        </div>
      </div>
      <SettingsCard title="Application">
        <SettingRow
          label="License"
          description="Free and open source under the MIT License."
          control={<LinkButton link="license">View license</LinkButton>}
        />
      </SettingsCard>
      <SettingsCard title="Project">
        <SettingRow
          label="Source code"
          description="Banqeer is developed in the open on GitHub."
          control={<LinkButton link="repository">Open on GitHub</LinkButton>}
        />
        <SettingRow
          label="Report an issue"
          description="Found a bug or have an idea? Tell us on GitHub."
          control={<LinkButton link="issues">Report an issue</LinkButton>}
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
