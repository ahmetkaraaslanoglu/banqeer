import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { UrlBar } from "@/features/request-editor/url-bar";
import { ResponseSummary } from "@/features/response-viewer/response-summary";
import { TabBar } from "@/features/tabs/tab-bar";
import { useTabsStore } from "@/features/tabs/store";
import { getAppInfo } from "@/lib/ipc/commands/app";
import type { AppInfo } from "@/lib/ipc/schemas/app";

import { Appearance } from "@/features/settings/appearance";

import { ActivityBar } from "./activity-bar";
import { sectionLabel, useNavigationStore } from "./navigation";
import { retryFailed, startApp, useStartup } from "./startup";
import { useThemeSync } from "./theme";

/** The application: startup loading, then sidebar and the active tab. */
export function AppShell() {
  const startup = useStartup();
  useThemeSync();

  useEffect(() => {
    void startApp();
  }, []);

  if (startup.status === "loading") {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (startup.status === "error") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p role="alert" className="text-sm text-destructive">
          {startup.error.message}
        </p>
        <Button variant="outline" size="sm" onClick={() => void retryFailed()}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="flex h-full">
      <ActivityBar />
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col">
        <TabBar />
        <ActiveTab />
      </main>
    </div>
  );
}

function Sidebar() {
  const section = useNavigationStore((state) => state.section);
  const open = useNavigationStore((state) => state.sidebarOpen);
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    let current = true;
    getAppInfo().then(
      (result) => {
        if (current) setInfo(result);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, []);

  if (!open) return null;
  return (
    <aside
      aria-label="Sidebar"
      className="flex w-64 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground"
    >
      <h2 className="px-3 pt-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {sectionLabel(section)}
      </h2>
      {section === "settings" ? (
        <Appearance />
      ) : (
        <p className="px-3 py-2 text-sm text-muted-foreground">Coming soon</p>
      )}
      {info && (
        <p data-testid="app-info" className="mt-auto px-3 py-2 text-xs text-muted-foreground">
          {info.name} {info.version}
        </p>
      )}
    </aside>
  );
}

function ActiveTab() {
  const tab = useTabsStore((state) => state.tabs.find((entry) => entry.id === state.activeTabId));
  const newTab = useTabsStore((state) => state.newTab);

  if (!tab) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3">
        <p className="text-sm text-muted-foreground">No open requests</p>
        <Button onClick={() => newTab()}>New request</Button>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <UrlBar tab={tab} />
      <ResponseSummary tabId={tab.id} />
    </div>
  );
}
