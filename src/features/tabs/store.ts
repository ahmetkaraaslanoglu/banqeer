import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { create } from "zustand";

import { useCollectionsStore } from "@/features/collections/store";
import { selectActiveEnvironmentId, useEnvironmentsStore } from "@/features/environments/store";
import { titleFromUrl } from "@/features/history/history-view";
import { useHistoryStore } from "@/features/history/store";
import { getSavedRequest, saveRequest } from "@/lib/ipc/commands/collections";
import { exportCurl, importCurl } from "@/lib/ipc/commands/curl";
import { getHistoryEntry } from "@/lib/ipc/commands/history";
import { cancelRequest, executeRequest, newExecutionId } from "@/lib/ipc/commands/http";
import { revealSavedFile, saveResponseBody } from "@/lib/ipc/commands/response";
import { loadTabs, saveTabs } from "@/lib/ipc/commands/tabs";
import { ErrorCodeSchema, IpcError, type AppError } from "@/lib/ipc/errors";
import type { CollectionTree, FolderNode, SavedRequest } from "@/lib/ipc/schemas/collection";
import type { HistoryEntry } from "@/lib/ipc/schemas/history";
import type { HttpResponse } from "@/lib/ipc/schemas/http";
import type { SavedBody } from "@/lib/ipc/schemas/response";
import { createEmptyDraft, type RequestDraft } from "@/lib/ipc/schemas/request";
import type { TabState } from "@/lib/ipc/schemas/tab";

/** Title of a new scratch tab. */
export const UNTITLED = "Untitled request";
/** Title of a tab opened from a pasted cURL command. */
export const IMPORTED = "Imported request";
/** Delay between the last change and `tabs_save`. */
export const PERSIST_DELAY_MS = 500;

/** An open tab in memory. Drafts can hold secrets (ADR-0008): never log. */
export type Tab = {
  id: string;
  /** Linked saved request; `null` for scratch tabs. */
  requestId: string | null;
  /** Location of the linked request; `null` for scratch tabs. */
  collectionId: string | null;
  folderId: string | null;
  title: string;
  /** The current, possibly unsaved draft. */
  draft: RequestDraft;
  /** Last saved snapshot; `null` for scratch tabs. */
  savedDraft: RequestDraft | null;
};

export type SaveTarget = { collectionId: string; folderId: string | null; name: string };

export type TabsStatus = "idle" | "loading" | "ready" | "error";

export type ExecutionStatus = "idle" | "sending" | "done" | "error" | "cancelled";

/** The send state of one tab (kept outside `Tab`, so it is never persisted). */
export type TabExecution = {
  status: ExecutionStatus;
  /** The id a result is accepted for; set only while `sending`. */
  executionId: string | null;
  /** Last response; kept while sending again, cleared by an error. */
  response: HttpResponse | null;
  error: AppError | null;
  /** Where the shown response was saved; cleared when a new result replaces it. */
  savedPath: string | null;
  /**
   * `createdAt` of the history entry the shown result was recorded in, when
   * the tab was opened from history; `null` for a live result.
   */
  fromHistory: string | null;
};

export const IDLE_EXECUTION: TabExecution = {
  status: "idle",
  executionId: null,
  response: null,
  error: null,
  savedPath: null,
  fromHistory: null,
};

const EXTENSIONS: Record<string, string> = {
  "application/json": "json",
  "text/html": "html",
  "application/xml": "xml",
  "text/xml": "xml",
  "text/plain": "txt",
  "text/csv": "csv",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "application/zip": "zip",
};

/** Default name for the save dialog: `response.<extension from content type>`. */
export function suggestedFileName(response: Pick<HttpResponse, "contentType">): string {
  const mime = (response.contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const extension = EXTENSIONS[mime] ?? (mime.endsWith("+json") ? "json" : "bin");
  return `response.${extension}`;
}

export type TabsState = {
  tabs: Tab[];
  activeTabId: string | null;
  /** Send state per tab id. */
  executions: Record<string, TabExecution>;
  status: TabsStatus;
  error: AppError | null;
  /** Restores the saved session; persistence starts once this succeeds. */
  load: () => Promise<void>;
  /** Opens and activates an empty scratch tab; returns its id. */
  newTab: () => string;
  /** Opens and activates a scratch tab with `draft` (history "open in new tab"). */
  openDraft: (draft: RequestDraft, title: string) => string;
  /** Activates the tab linked to `requestId`, or opens it; returns whether it worked. */
  openSavedRequest: (requestId: string) => Promise<boolean>;
  /** Opens a history entry in a new tab with its recorded result; returns the tab id. */
  openHistoryEntry: (id: string) => Promise<string | null>;
  /** Opens a history entry in a new tab and sends it with the active environment. */
  replayHistoryEntry: (id: string) => Promise<string | null>;
  closeTab: (id: string) => void;
  /** Moves tab `id` so it ends at `toIndex` (counted without it); the active tab stays. */
  moveTab: (id: string, toIndex: number) => void;
  setActiveTab: (id: string) => void;
  updateDraft: (id: string, draft: RequestDraft) => void;
  /** Saves a linked tab in place; returns the stored request or `null`. */
  saveTab: (id: string) => Promise<SavedRequest | null>;
  /** Saves the tab as a new request and links it; returns it or `null`. */
  saveTabAs: (id: string, target: SaveTarget) => Promise<SavedRequest | null>;
  /** Applies a new collection tree to linked tabs (deleted → scratch). */
  syncWithCollections: (collections: CollectionTree[]) => void;
  /** Writes the session now instead of waiting for the debounce. */
  flushSession: () => Promise<void>;
  /** Sends the tab's current draft; a running send of the tab is cancelled. */
  send: (id: string) => Promise<void>;
  /** Cancels the tab's running send. */
  cancel: (id: string) => Promise<void>;
  /** Asks where to save the shown response body and saves it; `null` if not saved. */
  saveResponseBody: (id: string) => Promise<SavedBody | null>;
  /** Shows the saved copy in the file manager; returns whether it worked. */
  revealSavedResponse: (id: string) => Promise<boolean>;
  /** Imports a cURL command into a new scratch tab; `null` on failure (`error` set). */
  openFromCurl: (command: string) => Promise<{ tabId: string; warnings: string[] } | null>;
  /**
   * Replaces the tab's draft with a parsed cURL command (URL-field paste);
   * the warnings, or `null` with `error` set when it cannot be parsed.
   */
  applyCurl: (id: string, command: string) => Promise<{ warnings: string[] } | null>;
  /**
   * The tab's current draft as a cURL command, with the active environment.
   * The UI warns about secrets before passing `resolveVariables: true`
   * (ADR-0008). `null` on failure (`error` set).
   */
  exportTabAsCurl: (id: string, resolveVariables: boolean) => Promise<string | null>;
};

/** The tab's send state, or an idle default. */
/** The result recorded in a history entry, as a tab execution. */
export function recordedExecution(entry: HistoryEntry): TabExecution {
  if (entry.statusCode === null) {
    return {
      ...IDLE_EXECUTION,
      status: "error",
      error: {
        code: ErrorCodeSchema.catch("internal").parse(entry.errorCode),
        message: entry.errorMessage ?? "The request failed.",
      },
      fromHistory: entry.createdAt,
    };
  }
  const response: HttpResponse = {
    executionId: `history:${entry.id}`,
    status: entry.statusCode,
    statusText: entry.statusText ?? "",
    headers: entry.responseHeaders ?? [],
    contentType: entry.contentType,
    body:
      entry.responseBody === null
        ? { kind: "binary" }
        : { kind: "text", text: entry.responseBody, truncated: entry.responseBodyTruncated },
    sizeBytes: entry.sizeBytes ?? 0,
    durationMs: entry.durationMs ?? 0,
    unresolvedVariables: [],
    tlsVerificationDisabled: false,
    historyEntryId: entry.id,
  };
  return { ...IDLE_EXECUTION, status: "done", response, fromHistory: entry.createdAt };
}

export function selectTabExecution(state: TabsState, tabId: string): TabExecution {
  return state.executions[tabId] ?? IDLE_EXECUTION;
}

/** Cancels without waiting; the result of that execution is ignored anyway. */
function cancelInBackground(executionId: string) {
  cancelRequest(executionId).catch(() => undefined);
}

function toAppError(error: unknown): AppError {
  return error instanceof IpcError
    ? error.appError
    : { code: "internal", message: "Unexpected error." };
}

/** Structural equality for JSON-like values (key order does not matter). */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => jsonEqual(item, b[index]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  // Like JSON, a key holding `undefined` counts as absent.
  const defined = (record: Record<string, unknown>) =>
    Object.keys(record).filter((key) => record[key] !== undefined);
  const keys = defined(left);
  return (
    keys.length === defined(right).length &&
    keys.every((key) => right[key] !== undefined && jsonEqual(left[key], right[key]))
  );
}

/** Linked tab: differs from the saved snapshot. Scratch tab: not empty. */
export function isTabDirty(tab: Tab): boolean {
  return !jsonEqual(tab.draft, tab.savedDraft ?? createEmptyDraft());
}

function scratchTab(id: string, title: string, draft: RequestDraft): Tab {
  return {
    id,
    requestId: null,
    collectionId: null,
    folderId: null,
    title,
    draft,
    savedDraft: null,
  };
}

function linkedTab(id: string, saved: SavedRequest, draft: RequestDraft | null): Tab {
  return {
    id,
    requestId: saved.id,
    collectionId: saved.collectionId,
    folderId: saved.folderId,
    title: saved.name,
    draft: draft ?? structuredClone(saved.draft),
    savedDraft: saved.draft,
  };
}

async function restore(stored: TabState): Promise<Tab | null> {
  if (stored.requestId === null) {
    return scratchTab(stored.id, stored.title, stored.draft ?? createEmptyDraft());
  }
  try {
    return linkedTab(stored.id, await getSavedRequest(stored.requestId), stored.draft);
  } catch {
    // The request is gone or unreadable: keep what was typed, if anything.
    return stored.draft === null ? null : scratchTab(stored.id, stored.title, stored.draft);
  }
}

/** The payload of `tabs_save` for the current state. */
export function toSession(state: Pick<TabsState, "tabs" | "activeTabId">): TabState[] {
  return state.tabs.map((tab, position) => ({
    id: tab.id,
    requestId: tab.requestId,
    title: tab.title,
    draft: tab.requestId === null || isTabDirty(tab) ? tab.draft : null,
    position,
    isActive: tab.id === state.activeTabId,
  }));
}

type Location = { name: string; collectionId: string; folderId: string | null };

function requestLocations(collections: CollectionTree[]): Map<string, Location> {
  const locations = new Map<string, Location>();
  const visit = (
    collectionId: string,
    folderId: string | null,
    folders: FolderNode[],
    requests: { id: string; name: string }[],
  ) => {
    for (const request of requests) {
      locations.set(request.id, { name: request.name, collectionId, folderId });
    }
    for (const folder of folders) visit(collectionId, folder.id, folder.folders, folder.requests);
  };
  for (const tree of collections) visit(tree.id, null, tree.folders, tree.requests);
  return locations;
}

export const useTabsStore = create<TabsState>()((set, get) => {
  function update(id: string, change: (tab: Tab) => Tab) {
    set((state) => ({ tabs: state.tabs.map((tab) => (tab.id === id ? change(tab) : tab)) }));
  }

  function open(tab: Tab): string {
    set((state) => ({ tabs: [...state.tabs, tab], activeTabId: tab.id }));
    return tab.id;
  }

  function setExecution(id: string, execution: TabExecution) {
    set((state) => ({ executions: { ...state.executions, [id]: execution } }));
  }

  /** Applies a result only if `executionId` is still current for the tab. */
  function isCurrent(id: string, executionId: string): boolean {
    const state = get();
    return (
      state.tabs.some((tab) => tab.id === id) && state.executions[id]?.executionId === executionId
    );
  }

  async function loadHistoryEntry(id: string): Promise<HistoryEntry | null> {
    set({ error: null });
    try {
      return await getHistoryEntry(id);
    } catch (error: unknown) {
      set({ error: toAppError(error) });
      return null;
    }
  }

  function refreshHistory() {
    const history = useHistoryStore.getState();
    if (history.status !== "idle") void history.load();
  }

  async function persistSaved(
    tabId: string,
    input: Parameters<typeof saveRequest>[0],
  ): Promise<SavedRequest | null> {
    set({ error: null });
    let saved: SavedRequest;
    try {
      saved = await saveRequest(input);
    } catch (error: unknown) {
      set({ error: toAppError(error) });
      return null;
    }
    // Keep the current draft: edits made during the save stay dirty.
    update(tabId, (tab) => linkedTab(tab.id, saved, tab.draft));
    await useCollectionsStore.getState().load();
    return saved;
  }

  return {
    tabs: [],
    activeTabId: null,
    executions: {},
    status: "idle",
    error: null,

    load: async () => {
      set({ status: "loading", error: null });
      try {
        const stored = await loadTabs();
        const restored = await Promise.all(stored.map(restore));
        const tabs = restored.filter((tab): tab is Tab => tab !== null);
        const flagged = stored.find((tab) => tab.isActive)?.id;
        const activeTabId = tabs.find((tab) => tab.id === flagged)?.id ?? tabs[0]?.id ?? null;
        set({ tabs, activeTabId, status: "ready" });
      } catch (error: unknown) {
        set({ status: "error", error: toAppError(error) });
      }
    },

    newTab: () => open(scratchTab(crypto.randomUUID(), UNTITLED, createEmptyDraft())),

    openDraft: (draft, title) =>
      open(scratchTab(crypto.randomUUID(), title.trim() || UNTITLED, structuredClone(draft))),

    openSavedRequest: async (requestId) => {
      const existing = get().tabs.find((tab) => tab.requestId === requestId);
      if (existing) {
        set({ activeTabId: existing.id });
        return true;
      }
      try {
        const saved = await getSavedRequest(requestId);
        open(linkedTab(crypto.randomUUID(), saved, null));
        return true;
      } catch (error: unknown) {
        set({ error: toAppError(error) });
        return false;
      }
    },

    openHistoryEntry: async (id) => {
      const entry = await loadHistoryEntry(id);
      if (!entry) return null;
      const tabId = open(
        scratchTab(crypto.randomUUID(), titleFromUrl(entry.url, UNTITLED), entry.request),
      );
      setExecution(tabId, recordedExecution(entry));
      return tabId;
    },

    replayHistoryEntry: async (id) => {
      const entry = await loadHistoryEntry(id);
      if (!entry) return null;
      const tabId = open(
        scratchTab(crypto.randomUUID(), titleFromUrl(entry.url, UNTITLED), entry.request),
      );
      void get().send(tabId);
      return tabId;
    },

    moveTab: (id, toIndex) => {
      const tabs = get().tabs;
      const from = tabs.findIndex((tab) => tab.id === id);
      if (from === -1) return;
      const rest = tabs.filter((tab) => tab.id !== id);
      const to = Math.max(0, Math.min(toIndex, rest.length));
      if (to === from) return;
      const moved = tabs[from] as Tab;
      set({ tabs: [...rest.slice(0, to), moved, ...rest.slice(to)] });
    },

    closeTab: (id) => {
      const running = get().executions[id];
      if (running?.status === "sending" && running.executionId !== null) {
        cancelInBackground(running.executionId);
      }
      set((state) => {
        const index = state.tabs.findIndex((tab) => tab.id === id);
        if (index === -1) return state;
        const tabs = state.tabs.filter((tab) => tab.id !== id);
        const activeTabId =
          state.activeTabId === id
            ? (tabs[index]?.id ?? tabs[index - 1]?.id ?? null)
            : state.activeTabId;
        const executions = Object.fromEntries(
          Object.entries(state.executions).filter(([tabId]) => tabId !== id),
        );
        return { tabs, activeTabId, executions };
      });
    },

    setActiveTab: (id) => {
      if (get().tabs.some((tab) => tab.id === id)) set({ activeTabId: id });
    },

    updateDraft: (id, draft) => {
      update(id, (tab) => ({ ...tab, draft }));
    },

    saveTab: async (id) => {
      const tab = get().tabs.find((entry) => entry.id === id);
      if (!tab || tab.requestId === null || tab.collectionId === null) {
        set({
          error: { code: "validation", message: "This tab is not linked to a saved request." },
        });
        return null;
      }
      return persistSaved(id, {
        id: tab.requestId,
        collectionId: tab.collectionId,
        folderId: tab.folderId,
        name: tab.title,
        draft: tab.draft,
      });
    },

    saveTabAs: async (id, target) => {
      const tab = get().tabs.find((entry) => entry.id === id);
      if (!tab) return null;
      return persistSaved(id, { id: null, ...target, draft: tab.draft });
    },

    syncWithCollections: (collections) => {
      const locations = requestLocations(collections);
      let changed = false;
      const tabs = get().tabs.map((tab) => {
        if (tab.requestId === null) return tab;
        const location = locations.get(tab.requestId);
        if (!location) {
          changed = true;
          return scratchTab(tab.id, tab.title, tab.draft);
        }
        if (
          location.name === tab.title &&
          location.collectionId === tab.collectionId &&
          location.folderId === tab.folderId
        ) {
          return tab;
        }
        changed = true;
        return {
          ...tab,
          title: location.name,
          collectionId: location.collectionId,
          folderId: location.folderId,
        };
      });
      if (changed) set({ tabs });
    },

    flushSession: async () => {
      cancelScheduledPersist();
      if (get().status !== "ready") return;
      try {
        await saveTabs(toSession(get()));
      } catch (error: unknown) {
        set({ error: toAppError(error) });
      }
    },

    send: async (id) => {
      const tab = get().tabs.find((entry) => entry.id === id);
      if (!tab) return;
      const previous = selectTabExecution(get(), id);
      if (previous.status === "sending" && previous.executionId !== null) {
        cancelInBackground(previous.executionId);
      }
      const executionId = newExecutionId();
      setExecution(id, {
        ...previous,
        status: "sending",
        executionId,
        error: null,
        fromHistory: null,
      });

      try {
        const response = await executeRequest({
          executionId,
          request: tab.draft,
          environmentId: selectActiveEnvironmentId(useEnvironmentsStore.getState()),
          requestId: tab.requestId,
        });
        if (!isCurrent(id, executionId)) return;
        setExecution(id, {
          status: "done",
          executionId: null,
          response,
          error: null,
          savedPath: null,
          fromHistory: null,
        });
      } catch (error: unknown) {
        if (!isCurrent(id, executionId)) return;
        const appError = toAppError(error);
        if (appError.code === "cancelled") {
          setExecution(id, {
            ...selectTabExecution(get(), id),
            status: "cancelled",
            executionId: null,
          });
          return;
        }
        setExecution(id, {
          status: "error",
          executionId: null,
          response: null,
          error: appError,
          savedPath: null,
          fromHistory: null,
        });
      }
      refreshHistory();
    },

    cancel: async (id) => {
      const current = selectTabExecution(get(), id);
      if (current.status !== "sending" || current.executionId === null) return;
      setExecution(id, { ...current, status: "cancelled", executionId: null });
      try {
        await cancelRequest(current.executionId);
      } catch (error: unknown) {
        set({ error: toAppError(error) });
      }
    },

    saveResponseBody: async (id) => {
      const response = selectTabExecution(get(), id).response;
      if (!response) return null;
      let path: string | null;
      try {
        path = await saveDialog({ defaultPath: suggestedFileName(response) });
      } catch (error: unknown) {
        set({ error: toAppError(error) });
        return null;
      }
      if (path === null) return null;
      try {
        const saved = await saveResponseBody(response.executionId, path);
        const current = get().executions[id];
        if (current?.response?.executionId === response.executionId) {
          setExecution(id, { ...current, savedPath: saved.savedPath });
        }
        return saved;
      } catch (error: unknown) {
        set({ error: toAppError(error) });
        return null;
      }
    },

    revealSavedResponse: async (id) => {
      const current = selectTabExecution(get(), id);
      if (current.savedPath === null || current.response === null) return false;
      const executionId = current.response.executionId;
      try {
        await revealSavedFile(executionId);
        return true;
      } catch (error: unknown) {
        const appError = toAppError(error);
        set({ error: appError });
        const latest = get().executions[id];
        if (appError.code === "not_found" && latest?.response?.executionId === executionId) {
          setExecution(id, { ...latest, savedPath: null });
        }
        return false;
      }
    },

    openFromCurl: async (command) => {
      try {
        const { draft, warnings } = await importCurl(command);
        const tabId = open(scratchTab(crypto.randomUUID(), IMPORTED, draft));
        return { tabId, warnings };
      } catch (error: unknown) {
        set({ error: toAppError(error) });
        return null;
      }
    },

    applyCurl: async (id, command) => {
      if (!get().tabs.some((tab) => tab.id === id)) return null;
      try {
        const { draft, warnings } = await importCurl(command);
        get().updateDraft(id, draft);
        return { warnings };
      } catch (error: unknown) {
        set({ error: toAppError(error) });
        return null;
      }
    },

    exportTabAsCurl: async (id, resolveVariables) => {
      const tab = get().tabs.find((entry) => entry.id === id);
      if (!tab) return null;
      try {
        return await exportCurl({
          request: tab.draft,
          environmentId: selectActiveEnvironmentId(useEnvironmentsStore.getState()),
          resolveVariables,
        });
      } catch (error: unknown) {
        set({ error: toAppError(error) });
        return null;
      }
    },
  };
});

let persistTimer: ReturnType<typeof setTimeout> | null = null;

function cancelScheduledPersist() {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
}

// Debounced persistence: only after the session was loaded, so an early
// save can never overwrite the stored session.
useTabsStore.subscribe((state, previous) => {
  if (state.status !== "ready" || previous.status !== "ready") return;
  if (state.tabs === previous.tabs && state.activeTabId === previous.activeTabId) return;
  cancelScheduledPersist();
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void useTabsStore.getState().flushSession();
  }, PERSIST_DELAY_MS);
});

// Linked tabs follow renames, moves, and deletes in the collection tree.
useCollectionsStore.subscribe((state, previous) => {
  if (state.status === "ready" && state.collections !== previous.collections) {
    useTabsStore.getState().syncWithCollections(state.collections);
  }
});
