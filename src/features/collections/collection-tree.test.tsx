import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useTabsStore } from "@/features/tabs/store";
import type { CollectionTree as Tree, FolderNode } from "@/lib/ipc/schemas/collection";

import { CollectionTree } from "./collection-tree";
import { useCollectionsStore } from "./store";
import { useTreeState } from "./tree-state";

vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

const stamp = "2026-12-04T10:00:00.000Z";

function folder(id: string, name: string, extra: Partial<FolderNode> = {}): FolderNode {
  return {
    id,
    collectionId: "c1",
    parentFolderId: null,
    name,
    sortOrder: 0,
    createdAt: stamp,
    updatedAt: stamp,
    folders: [],
    requests: [],
    ...extra,
  };
}

const api: Tree = {
  id: "c1",
  name: "API",
  description: null,
  sortOrder: 0,
  createdAt: stamp,
  updatedAt: stamp,
  folders: [
    folder("f1", "Users", {
      folders: [folder("f2", "Admin", { parentFolderId: "f1" })],
      requests: [{ id: "r2", name: "List users", method: "GET", sortOrder: 0 }],
    }),
  ],
  requests: [{ id: "r1", name: "Health", method: "POST", sortOrder: 0 }],
};

const actions = {
  createCollection: vi.fn(),
  createFolder: vi.fn(),
  saveRequest: vi.fn(),
  updateCollection: vi.fn(),
  updateFolder: vi.fn(),
  renameRequest: vi.fn(),
  duplicateRequest: vi.fn(),
  duplicateFolder: vi.fn(),
  duplicateCollection: vi.fn(),
  deleteRequest: vi.fn(),
  deleteFolder: vi.fn(),
  deleteCollection: vi.fn(),
  moveItem: vi.fn(),
};
const openSavedRequest = vi.fn(() => Promise.resolve(true));

const names = () => screen.getAllByRole("treeitem").map((item) => item.getAttribute("aria-label"));

async function openMenu(name: string) {
  await userEvent.click(screen.getByRole("button", { name: `${name} actions` }));
}

describe("CollectionTree", () => {
  beforeEach(() => {
    for (const mock of Object.values(actions)) mock.mockReset();
    openSavedRequest.mockClear();
    useCollectionsStore.setState({ collections: [api], error: null, ...actions });
    useTabsStore.setState({ tabs: [], activeTabId: null, openSavedRequest });
    useTreeState.setState({ expanded: new Set(), renaming: null, deleting: null, moving: null });
  });
  afterEach(() => {
    cleanup();
  });

  it("shows the empty state", async () => {
    actions.createCollection.mockResolvedValue({ id: "c9" });
    useCollectionsStore.setState({ collections: [] });
    render(<CollectionTree />);
    expect(screen.getByText("No collections yet.")).toBeDefined();
    await userEvent.click(screen.getByRole("button", { name: "New collection" }));
    expect(actions.createCollection).toHaveBeenCalledWith("New collection");
    expect(useTreeState.getState().renaming).toBe("c9");
  });

  it("expands folders before requests and opens requests", async () => {
    render(<CollectionTree />);
    expect(names()).toEqual(["API"]);
    await userEvent.click(screen.getByRole("treeitem", { name: "API" }));
    expect(names()).toEqual(["API", "Users", "Health"]);
    expect(screen.getByRole("treeitem", { name: "API" }).getAttribute("aria-expanded")).toBe(
      "true",
    );
    await userEvent.click(screen.getByRole("treeitem", { name: "Users" }));
    expect(names()).toEqual(["API", "Users", "Admin", "List users", "Health"]);
    expect(screen.getByRole("treeitem", { name: "List users" }).getAttribute("aria-level")).toBe(
      "3",
    );

    await userEvent.click(screen.getByRole("treeitem", { name: "Health" }));
    expect(openSavedRequest).toHaveBeenCalledWith("r1");
    await userEvent.click(screen.getByRole("treeitem", { name: "API" }));
    expect(names()).toEqual(["API"]);
  });

  it("does not toggle or open a row when one of its menu items is chosen", async () => {
    actions.duplicateCollection.mockResolvedValue({});
    render(<CollectionTree />);
    await openMenu("API");
    await userEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    expect(actions.duplicateCollection).toHaveBeenCalledWith("c1");
    expect(screen.getByRole("treeitem", { name: "API" }).getAttribute("aria-expanded")).toBe(
      "false",
    );

    await userEvent.click(screen.getByRole("treeitem", { name: "API" }));
    await openMenu("Health");
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    expect(openSavedRequest).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "Name" })).toBeDefined();
  });

  it("highlights the active tab's request", () => {
    useTreeState.setState({ expanded: new Set(["c1"]) });
    useTabsStore.setState({
      tabs: [
        {
          id: "t1",
          requestId: "r1",
          collectionId: "c1",
          folderId: null,
          title: "Health",
          draft: {} as never,
          savedDraft: null,
        },
      ],
      activeTabId: "t1",
    });
    render(<CollectionTree />);
    expect(screen.getByRole("treeitem", { name: "Health" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(screen.getByRole("treeitem", { name: "Users" }).getAttribute("aria-selected")).toBe(
      "false",
    );
  });

  it("shows menu items per kind, also on right-click", async () => {
    useTreeState.setState({ expanded: new Set(["c1"]) });
    render(<CollectionTree />);
    const items = () => screen.getAllByRole("menuitem").map((item) => item.textContent);

    await openMenu("API");
    expect(items()).toEqual([
      "New request",
      "New folder",
      "Rename",
      "Duplicate",
      "Export…",
      "Delete",
    ]);
    await userEvent.keyboard("{Escape}");

    await openMenu("Users");
    expect(items()).toEqual([
      "New request",
      "New folder",
      "Rename",
      "Duplicate",
      "Move to…",
      "Delete",
    ]);
    await userEvent.keyboard("{Escape}");

    fireEvent.contextMenu(screen.getByRole("treeitem", { name: "Health" }));
    expect(items()).toEqual(["Open", "Rename", "Duplicate", "Move to…", "Delete"]);
  });

  it("creates a request in a folder, opens it, and starts renaming", async () => {
    useTreeState.setState({ expanded: new Set(["c1"]) });
    actions.saveRequest.mockResolvedValue({ id: "r9", collectionId: "c1", folderId: "f1" });
    render(<CollectionTree />);
    await openMenu("Users");
    await userEvent.click(screen.getByRole("menuitem", { name: "New request" }));
    expect(actions.saveRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        id: null,
        collectionId: "c1",
        folderId: "f1",
        name: "New request",
      }),
    );
    expect(openSavedRequest).toHaveBeenCalledWith("r9");
    expect(useTreeState.getState().expanded.has("f1")).toBe(true);
    expect(useTreeState.getState().renaming).toBe("r9");
  });

  it("creates a folder and renames it inline", async () => {
    actions.createFolder.mockResolvedValue({ id: "f9" });
    render(<CollectionTree />);
    await openMenu("API");
    await userEvent.click(screen.getByRole("menuitem", { name: "New folder" }));
    expect(actions.createFolder).toHaveBeenCalledWith("c1", null, "New folder");
    expect(useTreeState.getState().renaming).toBe("f9");
  });

  it("renames with Enter, cancels with Escape or an empty name", async () => {
    actions.updateCollection.mockResolvedValue({});
    render(<CollectionTree />);
    await openMenu("API");
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByRole("textbox", { name: "Name" });
    expect(document.activeElement).toBe(input);
    await userEvent.clear(input);
    await userEvent.type(input, "Public API{Enter}");
    expect(actions.updateCollection).toHaveBeenCalledWith("c1", "Public API", null);
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();

    await openMenu("API");
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Name" }), "x{Escape}");
    await openMenu("API");
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    await userEvent.clear(screen.getByRole("textbox", { name: "Name" }));
    await userEvent.keyboard("{Enter}");
    expect(actions.updateCollection).toHaveBeenCalledTimes(1);
  });

  it("renames a request through renameRequest", async () => {
    useTreeState.setState({ expanded: new Set(["c1"]), renaming: "r1" });
    actions.renameRequest.mockResolvedValue({});
    render(<CollectionTree />);
    await userEvent.type(screen.getByRole("textbox", { name: "Name" }), " check{Enter}");
    expect(actions.renameRequest).toHaveBeenCalledWith("r1", "Health check");
  });

  it("duplicates and deletes after confirmation", async () => {
    useTreeState.setState({ expanded: new Set(["c1"]) });
    actions.duplicateFolder.mockResolvedValue({});
    actions.deleteFolder.mockResolvedValue(true);
    render(<CollectionTree />);
    await openMenu("Users");
    await userEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    expect(actions.duplicateFolder).toHaveBeenCalledWith("f1");

    await openMenu("Users");
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = screen.getByRole("alertdialog", { name: "Delete Users?" });
    expect(within(dialog).getByText(/Everything inside it is deleted too/)).toBeDefined();
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(actions.deleteFolder).not.toHaveBeenCalled();

    await openMenu("Health");
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(actions.deleteRequest).toHaveBeenCalledWith("r1");
  });

  it("moves a folder, leaving out its own subtree", async () => {
    useTreeState.setState({ expanded: new Set(["c1"]) });
    actions.moveItem.mockResolvedValue(true);
    render(<CollectionTree />);
    await openMenu("Users");
    await userEvent.click(screen.getByRole("menuitem", { name: "Move to…" }));
    const dialog = screen.getByRole("dialog", { name: "Move Users" });
    const options = within(dialog)
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual(["API"]);
    expect(within(dialog).getByRole("button", { name: "Move" })).toHaveProperty("disabled", true);
    await userEvent.click(within(dialog).getByRole("option", { name: "API" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Move" }));
    expect(actions.moveItem).toHaveBeenCalledWith({
      kind: "folder",
      id: "f1",
      targetCollectionId: "c1",
      targetFolderId: null,
      index: 1,
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the store error", () => {
    useCollectionsStore.setState({ error: { code: "database", message: "Broken." } });
    render(<CollectionTree />);
    expect(screen.getByRole("alert").textContent).toBe("Broken.");
  });
});
