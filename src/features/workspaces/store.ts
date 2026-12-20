import { create } from "zustand";

import { useTreeState } from "@/features/collections/tree-state";
import { useCollectionsStore } from "@/features/collections/store";
import { useEnvironmentsStore } from "@/features/environments/store";
import { useExamplesStore } from "@/features/examples/store";
import { useHistoryStore } from "@/features/history/store";
import { useTabsStore } from "@/features/tabs/store";
import * as ipc from "@/lib/ipc/commands/workspaces";
import { IpcError } from "@/lib/ipc/errors";
import type { Workspace, WorkspaceList } from "@/lib/ipc/schemas/workspace";
import { toast } from "@/lib/toast";

function message(error: unknown): string {
  return error instanceof IpcError ? error.appError.message : "Unexpected error.";
}

export type WorkspacesState = {
  workspaces: Workspace[];
  activeId: string | null;
  /** A switch, create, or delete is in progress. */
  busy: boolean;
  load: () => Promise<void>;
  switchTo: (id: string) => Promise<boolean>;
  create: (name: string) => Promise<boolean>;
  rename: (id: string, name: string) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
};

/**
 * Reloads everything that belongs to a workspace after the active one
 * changed: collections, environments, history, examples, and the open tabs.
 */
async function reloadWorkspaceData(): Promise<void> {
  useTreeState.setState({ expanded: new Set(), renaming: null, deleting: null, moving: null });
  useExamplesStore.setState({ byRequest: {} });
  useHistoryStore.setState({ entries: [], status: "idle", hasMore: false });
  useTabsStore.setState({ executions: {} });
  await Promise.all([
    useCollectionsStore.getState().load(),
    useEnvironmentsStore.getState().load(),
    useTabsStore.getState().load(),
    useHistoryStore.getState().load(),
  ]);
}

/** Local workspaces (ADR-0021); failures become notifications. */
export const useWorkspacesStore = create<WorkspacesState>()((set, get) => {
  const apply = (list: WorkspaceList) => {
    set({ workspaces: list.workspaces, activeId: list.activeId });
  };

  /** Runs an action that may change the active workspace. */
  const changing = async (title: string, run: () => Promise<WorkspaceList>): Promise<boolean> => {
    set({ busy: true });
    const before = get().activeId;
    try {
      // The current tabs are saved to the workspace they belong to.
      await useTabsStore.getState().flushSession();
      const list = await run();
      apply(list);
      if (list.activeId !== before) await reloadWorkspaceData();
      return true;
    } catch (error: unknown) {
      toast.error(title, message(error));
      return false;
    } finally {
      set({ busy: false });
    }
  };

  return {
    workspaces: [],
    activeId: null,
    busy: false,

    load: async () => {
      try {
        apply(await ipc.listWorkspaces());
      } catch (error: unknown) {
        toast.error("Couldn't load the workspaces", message(error));
      }
    },

    switchTo: (id) =>
      get().activeId === id
        ? Promise.resolve(true)
        : changing("Couldn't switch the workspace", () => ipc.switchWorkspace(id)),

    create: (name) => changing("Couldn't create the workspace", () => ipc.createWorkspace(name)),

    rename: async (id, name) => {
      try {
        apply(await ipc.renameWorkspace(id, name));
        return true;
      } catch (error: unknown) {
        toast.error("Couldn't rename the workspace", message(error));
        return false;
      }
    },

    remove: (id) => changing("Couldn't delete the workspace", () => ipc.deleteWorkspace(id)),
  };
});

/** The active workspace, once loaded. */
export function useActiveWorkspace(): Workspace | null {
  return useWorkspacesStore(
    (state) => state.workspaces.find((workspace) => workspace.id === state.activeId) ?? null,
  );
}
