import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCollectionsStore } from "@/features/collections/store";
import { IpcError } from "@/lib/ipc/errors";
import type { CollectionTree, RequestSummary, SavedRequest } from "@/lib/ipc/schemas/collection";
import { createEmptyDraft, type RequestDraft } from "@/lib/ipc/schemas/request";
import type { TabState } from "@/lib/ipc/schemas/tab";

import {
  PERSIST_DELAY_MS,
  UNTITLED,
  isTabDirty,
  jsonEqual,
  toSession,
  useTabsStore,
  type Tab,
} from "./store";

const tabsIpc = vi.hoisted(() => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));
vi.mock("@/lib/ipc/commands/tabs", () => tabsIpc);

const collectionsIpc = vi.hoisted(() => ({
  listCollections: vi.fn(),
  getSavedRequest: vi.fn(),
  saveRequest: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/collections", () => collectionsIpc);

const stamp = "2026-12-02T10:00:00.000Z";
const notFound = new IpcError({ code: "not_found", message: "The request was not found." });
const dbError = new IpcError({ code: "database", message: "A database error occurred." });

function draft(url: string): RequestDraft {
  return { ...createEmptyDraft(), url };
}

function saved(id: string, url = `https://x/${id}`, name = `Request ${id}`): SavedRequest {
  return {
    id,
    collectionId: "c1",
    folderId: null,
    name,
    sortOrder: 0,
    draft: draft(url),
    createdAt: stamp,
    updatedAt: stamp,
  };
}

function stored(
  id: string,
  requestId: string | null,
  storedDraft: RequestDraft | null,
  isActive = false,
): TabState {
  return { id, requestId, title: `Tab ${id}`, draft: storedDraft, position: 0, isActive };
}

function tree(
  requests: { id: string; name: string }[],
  folderRequests: RequestSummary[] = [],
): CollectionTree {
  return {
    id: "c1",
    name: "C",
    description: null,
    sortOrder: 0,
    createdAt: stamp,
    updatedAt: stamp,
    folders: [
      {
        id: "f1",
        collectionId: "c1",
        parentFolderId: null,
        name: "F",
        sortOrder: 0,
        createdAt: stamp,
        updatedAt: stamp,
        folders: [],
        requests: folderRequests,
      },
    ],
    requests: requests.map((request, index) => ({ ...request, method: "GET", sortOrder: index })),
  };
}

function state() {
  return useTabsStore.getState();
}

function tabById(id: string): Tab {
  const tab = state().tabs.find((entry) => entry.id === id);
  if (!tab) throw new Error(`no tab ${id}`);
  return tab;
}

async function loadWith(session: TabState[]) {
  tabsIpc.loadTabs.mockResolvedValue(session);
  await state().load();
}

describe("tabs store", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const mock of [...Object.values(tabsIpc), ...Object.values(collectionsIpc)]) {
      mock.mockReset();
    }
    tabsIpc.saveTabs.mockResolvedValue(undefined);
    useTabsStore.setState({ tabs: [], activeTabId: null, status: "idle", error: null });
    useCollectionsStore.setState({ collections: [], status: "idle", saving: false, error: null });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  describe("helpers", () => {
    it("compares JSON values structurally", () => {
      expect(jsonEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
      // Like JSON, `undefined` counts as absent.
      expect(jsonEqual({ a: 1 }, { a: 1, b: undefined })).toBe(true);
      expect(jsonEqual({ a: 1 }, { a: 1, b: null })).toBe(false);
      expect(jsonEqual([1, 2], [2, 1])).toBe(false);
      expect(jsonEqual(null, {})).toBe(false);
    });

    it("applies the dirty rule", () => {
      const scratch: Tab = {
        id: "t",
        requestId: null,
        collectionId: null,
        folderId: null,
        title: UNTITLED,
        draft: createEmptyDraft(),
        savedDraft: null,
      };
      expect(isTabDirty(scratch)).toBe(false);
      expect(isTabDirty({ ...scratch, draft: draft("x") })).toBe(true);
      const linked = { ...scratch, requestId: "r", savedDraft: draft("x"), draft: draft("x") };
      expect(isTabDirty(linked)).toBe(false);
      expect(isTabDirty({ ...linked, draft: draft("y") })).toBe(true);
    });
  });

  describe("load", () => {
    it("restores clean, dirty and scratch tabs and the active one", async () => {
      collectionsIpc.getSavedRequest.mockImplementation((id: string) => Promise.resolve(saved(id)));
      await loadWith([
        stored("a", "r1", null),
        stored("b", "r2", draft("dirty"), true),
        stored("c", null, draft("scratch")),
      ]);

      expect(state().status).toBe("ready");
      expect(state().activeTabId).toBe("b");
      expect(tabById("a")).toMatchObject({ title: "Request r1", collectionId: "c1" });
      expect(isTabDirty(tabById("a"))).toBe(false);
      expect(tabById("b").draft).toEqual(draft("dirty"));
      expect(isTabDirty(tabById("b"))).toBe(true);
      expect(tabById("c")).toMatchObject({ requestId: null, title: "Tab c" });
      expect(tabsIpc.saveTabs).not.toHaveBeenCalled();
    });

    it("turns a missing request into a scratch tab or drops it", async () => {
      collectionsIpc.getSavedRequest.mockRejectedValue(notFound);
      await loadWith([stored("a", "gone", draft("typed"), true), stored("b", "gone2", null)]);

      expect(state().tabs.map((tab) => tab.id)).toEqual(["a"]);
      expect(tabById("a")).toMatchObject({ requestId: null, savedDraft: null });
      expect(tabById("a").draft).toEqual(draft("typed"));
    });

    it("falls back to the first tab and to nothing", async () => {
      await loadWith([stored("a", null, null), stored("b", null, null)]);
      expect(state().activeTabId).toBe("a");
      expect(tabById("a").draft).toEqual(createEmptyDraft());

      await loadWith([]);
      expect(state().tabs).toEqual([]);
      expect(state().activeTabId).toBeNull();
    });

    it("records a load failure and never persists", async () => {
      tabsIpc.loadTabs.mockRejectedValue(dbError);
      await state().load();
      expect(state().status).toBe("error");

      state().newTab();
      await vi.advanceTimersByTimeAsync(PERSIST_DELAY_MS * 2);
      await state().flushSession();
      expect(tabsIpc.saveTabs).not.toHaveBeenCalled();
    });
  });

  describe("tab actions", () => {
    beforeEach(async () => {
      await loadWith([]);
    });

    it("opens, activates and closes tabs with the right neighbour", () => {
      const a = state().newTab();
      const b = state().openDraft(draft("h"), "  ");
      const c = state().newTab();
      expect(tabById(b)).toMatchObject({ title: UNTITLED, requestId: null });
      expect(state().activeTabId).toBe(c);

      state().setActiveTab(b);
      state().closeTab(b);
      expect(state().activeTabId).toBe(c);
      state().closeTab(c);
      expect(state().activeTabId).toBe(a);
      state().setActiveTab("missing");
      expect(state().activeTabId).toBe(a);
      state().closeTab(a);
      expect(state().activeTabId).toBeNull();
    });

    it("openDraft copies the draft", () => {
      const source = draft("h");
      const id = state().openDraft(source, "History");
      source.url = "changed";
      expect(tabById(id).draft.url).toBe("h");
      expect(tabById(id).title).toBe("History");
    });

    it("openSavedRequest reuses an open tab", async () => {
      collectionsIpc.getSavedRequest.mockResolvedValue(saved("r1"));
      await expect(state().openSavedRequest("r1")).resolves.toBe(true);
      const first = state().activeTabId;
      state().newTab();
      await expect(state().openSavedRequest("r1")).resolves.toBe(true);
      expect(state().activeTabId).toBe(first);
      expect(collectionsIpc.getSavedRequest).toHaveBeenCalledTimes(1);

      collectionsIpc.getSavedRequest.mockRejectedValue(notFound);
      await expect(state().openSavedRequest("r9")).resolves.toBe(false);
      expect(state().error?.code).toBe("not_found");
    });

    it("updateDraft marks a linked tab dirty", async () => {
      collectionsIpc.getSavedRequest.mockResolvedValue(saved("r1"));
      await state().openSavedRequest("r1");
      const id = state().activeTabId ?? "";
      state().updateDraft(id, draft("edited"));
      expect(isTabDirty(tabById(id))).toBe(true);
    });
  });

  describe("saving", () => {
    beforeEach(async () => {
      await loadWith([]);
      collectionsIpc.listCollections.mockResolvedValue([]);
    });

    it("saves a linked tab in place and reloads collections", async () => {
      collectionsIpc.getSavedRequest.mockResolvedValue(saved("r1"));
      await state().openSavedRequest("r1");
      const id = state().activeTabId ?? "";
      state().updateDraft(id, draft("edited"));
      collectionsIpc.listCollections.mockResolvedValue([tree([{ id: "r1", name: "Request r1" }])]);
      collectionsIpc.saveRequest.mockImplementation((input: { draft: RequestDraft }) =>
        Promise.resolve({ ...saved("r1"), draft: input.draft }),
      );

      const result = await state().saveTab(id);
      expect(result?.id).toBe("r1");
      expect(collectionsIpc.saveRequest).toHaveBeenCalledWith({
        id: "r1",
        collectionId: "c1",
        folderId: null,
        name: "Request r1",
        draft: draft("edited"),
      });
      expect(isTabDirty(tabById(id))).toBe(false);
      expect(collectionsIpc.listCollections).toHaveBeenCalled();
    });

    it("saveTabAs links a scratch tab; edits during the save stay dirty", async () => {
      const id = state().openDraft(draft("v1"), "Scratch");
      collectionsIpc.listCollections.mockResolvedValue([
        tree([], [{ id: "r5", name: "New", method: "GET" as const, sortOrder: 0 }]),
      ]);
      let finish: (value: SavedRequest) => void = () => undefined;
      collectionsIpc.saveRequest.mockReturnValue(
        new Promise<SavedRequest>((resolve) => {
          finish = resolve;
        }),
      );

      const pending = state().saveTabAs(id, { collectionId: "c1", folderId: "f1", name: "New" });
      state().updateDraft(id, draft("v2"));
      finish({ ...saved("r5", "v1", "New"), folderId: "f1" });
      await pending;

      expect(collectionsIpc.saveRequest).toHaveBeenCalledWith({
        id: null,
        collectionId: "c1",
        folderId: "f1",
        name: "New",
        draft: draft("v1"),
      });
      expect(tabById(id)).toMatchObject({ requestId: "r5", title: "New", folderId: "f1" });
      expect(tabById(id).draft).toEqual(draft("v2"));
      expect(isTabDirty(tabById(id))).toBe(true);
    });

    it("reports save failures and refuses saveTab on a scratch tab", async () => {
      const id = state().newTab();
      await expect(state().saveTab(id)).resolves.toBeNull();
      expect(state().error?.code).toBe("validation");
      expect(collectionsIpc.saveRequest).not.toHaveBeenCalled();

      collectionsIpc.saveRequest.mockRejectedValue(dbError);
      await expect(
        state().saveTabAs(id, { collectionId: "c1", folderId: null, name: "N" }),
      ).resolves.toBeNull();
      expect(state().error?.code).toBe("database");
      expect(tabById(id).requestId).toBeNull();
    });
  });

  describe("collections sync", () => {
    it("follows renames and moves and turns deleted requests into scratch tabs", async () => {
      collectionsIpc.getSavedRequest.mockImplementation((id: string) => Promise.resolve(saved(id)));
      await loadWith([stored("a", "r1", null), stored("b", "r2", draft("typed"))]);

      useCollectionsStore.setState({
        status: "ready",
        collections: [
          tree([], [{ id: "r1", name: "Renamed", method: "GET" as const, sortOrder: 0 }]),
        ],
      });

      expect(tabById("a")).toMatchObject({ title: "Renamed", folderId: "f1", requestId: "r1" });
      expect(tabById("b")).toMatchObject({
        requestId: null,
        savedDraft: null,
        title: "Request r2",
      });
      expect(tabById("b").draft).toEqual(draft("typed"));
    });

    it("ignores trees while the collections store is not ready", async () => {
      collectionsIpc.getSavedRequest.mockResolvedValue(saved("r1"));
      await loadWith([stored("a", "r1", null)]);
      useCollectionsStore.setState({ status: "loading", collections: [] });
      expect(tabById("a").requestId).toBe("r1");
    });
  });

  describe("persistence", () => {
    it("debounces tabs_save and sends the session shape", async () => {
      collectionsIpc.getSavedRequest.mockImplementation((id: string) => Promise.resolve(saved(id)));
      await loadWith([stored("clean", "r1", null), stored("dirty", "r2", null)]);
      state().updateDraft("dirty", draft("edited"));
      const scratch = state().newTab();
      await vi.advanceTimersByTimeAsync(PERSIST_DELAY_MS - 1);
      expect(tabsIpc.saveTabs).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(tabsIpc.saveTabs).toHaveBeenCalledTimes(1);
      expect(tabsIpc.saveTabs).toHaveBeenCalledWith([
        {
          id: "clean",
          requestId: "r1",
          title: "Request r1",
          draft: null,
          position: 0,
          isActive: false,
        },
        {
          id: "dirty",
          requestId: "r2",
          title: "Request r2",
          draft: draft("edited"),
          position: 1,
          isActive: false,
        },
        {
          id: scratch,
          requestId: null,
          title: UNTITLED,
          draft: createEmptyDraft(),
          position: 2,
          isActive: true,
        },
      ]);
    });

    it("flushSession saves at once and records failures", async () => {
      await loadWith([]);
      state().newTab();
      tabsIpc.saveTabs.mockRejectedValue(dbError);
      await state().flushSession();
      expect(tabsIpc.saveTabs).toHaveBeenCalledTimes(1);
      expect(state().error?.code).toBe("database");
      await vi.advanceTimersByTimeAsync(PERSIST_DELAY_MS);
      expect(tabsIpc.saveTabs).toHaveBeenCalledTimes(1);
    });

    it("toSession marks only the active tab", () => {
      const session = toSession({
        tabs: [
          {
            id: "a",
            requestId: null,
            collectionId: null,
            folderId: null,
            title: "A",
            draft: createEmptyDraft(),
            savedDraft: null,
          },
        ],
        activeTabId: null,
      });
      expect(session[0]?.isActive).toBe(false);
    });
  });
});
