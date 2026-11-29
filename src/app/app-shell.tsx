import { useCallback, useEffect, useState } from "react";

import { CodeEditor } from "@/components/editor/code-editor";
import { Button } from "@/components/ui/button";
import { getAppInfo } from "@/lib/ipc/commands/app";
import { IpcError } from "@/lib/ipc/errors";
import type { AppInfo } from "@/lib/ipc/schemas/app";

type InfoState =
  { status: "loading" } | { status: "ready"; info: AppInfo } | { status: "error"; message: string };

/** Empty application shell: sidebar placeholder and main area. */
export function AppShell() {
  const [state, setState] = useState<InfoState>({ status: "loading" });

  const fetchInfo = useCallback(() => {
    getAppInfo().then(
      (info) => {
        setState({ status: "ready", info });
      },
      (error: unknown) => {
        const message = error instanceof IpcError ? error.message : "Unexpected error.";
        setState({ status: "error", message });
      },
    );
  }, []);

  useEffect(() => {
    fetchInfo();
  }, [fetchInfo]);

  const retry = () => {
    setState({ status: "loading" });
    fetchInfo();
  };

  return (
    <div className="flex h-full">
      <aside
        aria-label="Sidebar"
        className="flex w-64 shrink-0 flex-col border-r bg-sidebar p-3 text-sidebar-foreground"
      >
        <p className="text-sm text-muted-foreground">Collections</p>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-10 items-center gap-3 border-b px-4 text-sm">
          {state.status === "loading" && <span className="text-muted-foreground">Loading…</span>}
          {state.status === "ready" && (
            <span data-testid="app-info">
              {state.info.name} {state.info.version}
            </span>
          )}
          {state.status === "error" && (
            <>
              <span role="alert" className="text-destructive">
                {state.message}
              </span>
              <Button size="sm" variant="outline" onClick={retry}>
                Retry
              </Button>
            </>
          )}
        </header>
        <CodeEditor ariaLabel="Empty editor" className="flex-1 overflow-auto" />
      </main>
    </div>
  );
}
