import { CircleAlert } from "lucide-react";
import { useEffect } from "react";

import { VariablesContext } from "@/components/editor/variables";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/toaster";
import { CollectionTree } from "@/features/collections/collection-tree";
import { SaveDialog } from "@/features/collections/save-dialog";
import { CurlImportDialog } from "@/features/import-export/curl-import-dialog";
import { useSaveShortcut } from "@/features/collections/save-tab";
import { EnvironmentList } from "@/features/environments/environment-list";
import { HistoryList } from "@/features/history/history-list";
import { useVariableResolver } from "@/features/environments/variables";
import { RequestEditor } from "@/features/request-editor/request-editor";
import { UrlBar } from "@/features/request-editor/url-bar";
import { ResponseViewer } from "@/features/response-viewer/response-viewer";
import { TabBar } from "@/features/tabs/tab-bar";
import { useTabsStore } from "@/features/tabs/store";

import { SettingsNav } from "@/features/settings/settings-nav";
import { SettingsView } from "@/features/settings/settings-view";
import { TlsBanner } from "@/features/settings/tls-banner";

import { UpdateQuestion } from "@/features/updates/update-question";
import { WorkspaceSwitcher } from "@/features/workspaces/workspace-switcher";

import { ActivityBar } from "./activity-bar";
import { EmptyTab } from "./empty-tab";
import { useStoreErrorToasts } from "./error-toasts";
import { useNavigationStore } from "./navigation";
import { SplitPane } from "./split-pane";
import { retryFailed, startApp, useStartup } from "./startup";
import { useThemeSync } from "./theme";

/** The application: startup loading, then sidebar and the active tab. */
export function AppShell() {
  const startup = useStartup();
  useThemeSync();
  useSaveShortcut();
  useStoreErrorToasts(startup.status === "ready");
  // Settings fill the main area: no request tabs (and no "+") meanwhile.
  const settingsOpen = useNavigationStore((state) => state.mainView === "settings");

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
      <div className="flex h-full items-center justify-center p-6">
        <div
          role="alert"
          className="flex w-full max-w-md flex-col items-center gap-3 rounded-lg border border-dashed bg-muted/30 p-6 text-center"
        >
          <span className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <CircleAlert aria-hidden className="size-5" />
          </span>
          <h1 className="text-sm font-semibold">banqeer couldn&apos;t start</h1>
          <p className="text-xs text-muted-foreground select-text">{startup.error.message}</p>
          <Button variant="outline" size="sm" onClick={() => void retryFailed()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full">
      <ActivityBar />
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col">
        {settingsOpen ? (
          <>
            <TlsBanner />
            <SettingsView />
          </>
        ) : (
          <>
            <TabBar />
            <TlsBanner />
            <ActiveTab />
          </>
        )}
      </main>
      <SaveDialog />
      <Toaster />
      <UpdateQuestion ready={startup.status === "ready"} />
      <CurlImportDialog />
    </div>
  );
}

function Sidebar() {
  const section = useNavigationStore((state) => state.section);
  const open = useNavigationStore((state) => state.sidebarOpen);
  if (!open) return null;
  return (
    <aside
      aria-label="Sidebar"
      className="flex w-64 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground"
    >
      {section !== "settings" && <WorkspaceSwitcher />}
      {section === "collections" ? (
        <CollectionTree />
      ) : section === "environments" ? (
        <EnvironmentList />
      ) : section === "history" ? (
        <HistoryList />
      ) : (
        <SettingsNav />
      )}
    </aside>
  );
}

function ActiveTab() {
  const tab = useTabsStore((state) => state.tabs.find((entry) => entry.id === state.activeTabId));
  const variables = useVariableResolver();

  if (!tab) return <EmptyTab />;
  return (
    <VariablesContext.Provider value={variables}>
      <div className="flex min-h-0 flex-1 flex-col">
        <UrlBar key={tab.id} tab={tab} />
        <SplitPane top={<RequestEditor tab={tab} />} bottom={<ResponseViewer tabId={tab.id} />} />
      </div>
    </VariablesContext.Provider>
  );
}
