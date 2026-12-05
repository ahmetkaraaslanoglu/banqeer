import { X } from "lucide-react";
import { useEffect } from "react";

import { VariablesContext } from "@/components/editor/variables";
import { Button } from "@/components/ui/button";
import { CollectionTree } from "@/features/collections/collection-tree";
import { SaveDialog } from "@/features/collections/save-dialog";
import { useSaveShortcut } from "@/features/collections/save-tab";
import { EnvironmentList } from "@/features/environments/environment-list";
import { HistoryList } from "@/features/history/history-list";
import { useVariableResolver } from "@/features/environments/variables";
import { RequestEditor } from "@/features/request-editor/request-editor";
import { UrlBar } from "@/features/request-editor/url-bar";
import { ResponseViewer } from "@/features/response-viewer/response-viewer";
import { TabBar } from "@/features/tabs/tab-bar";
import { useTabsStore } from "@/features/tabs/store";

import { Appearance } from "@/features/settings/appearance";

import { ActivityBar } from "./activity-bar";
import { sectionLabel, useNavigationStore } from "./navigation";
import { SplitPane } from "./split-pane";
import { retryFailed, startApp, useStartup } from "./startup";
import { useThemeSync } from "./theme";
import { useAppInfo } from "./use-app-info";

/** The application: startup loading, then sidebar and the active tab. */
export function AppShell() {
  const startup = useStartup();
  useThemeSync();
  useSaveShortcut();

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
        <TabsError />
        <ActiveTab />
      </main>
      <SaveDialog />
    </div>
  );
}

function Sidebar() {
  const section = useNavigationStore((state) => state.section);
  const open = useNavigationStore((state) => state.sidebarOpen);
  const info = useAppInfo();

  if (!open) return null;
  return (
    <aside
      aria-label="Sidebar"
      className="flex w-64 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground"
    >
      {section === "collections" ? (
        <CollectionTree />
      ) : section === "environments" ? (
        <EnvironmentList />
      ) : section === "history" ? (
        <HistoryList />
      ) : (
        <>
          <h2 className="px-3 pt-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {sectionLabel(section)}
          </h2>
          {section === "settings" ? (
            <Appearance />
          ) : (
            <p className="px-3 py-2 text-sm text-muted-foreground">Coming soon</p>
          )}
        </>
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
  const variables = useVariableResolver();

  if (!tab) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3">
        <p className="text-sm text-muted-foreground">No open requests</p>
        <Button onClick={() => newTab()}>New request</Button>
      </div>
    );
  }
  return (
    <VariablesContext.Provider value={variables}>
      <div className="flex min-h-0 flex-1 flex-col">
        <UrlBar key={tab.id} tab={tab} />
        <SplitPane top={<RequestEditor tab={tab} />} bottom={<ResponseViewer tabId={tab.id} />} />
      </div>
    </VariablesContext.Provider>
  );
}

/** The last failed tab action (e.g. a save), until dismissed. */
function TabsError() {
  const error = useTabsStore((state) => state.error);
  if (!error) return null;
  return (
    <div className="flex items-center gap-2 border-b bg-destructive/10 px-3 py-1 text-xs text-destructive">
      <p role="alert" className="min-w-0 flex-1 truncate">
        {error.message}
      </p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => {
          useTabsStore.setState({ error: null });
        }}
        className="flex size-5 items-center justify-center rounded-sm outline-none hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </div>
  );
}
