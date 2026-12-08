import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useTabsStore } from "@/features/tabs/store";
import type { CollectionTree as Tree } from "@/lib/ipc/schemas/collection";

import { CollectionTree } from "./collection-tree";
import { useCollectionsStore } from "./store";
import { useTreeState } from "./tree-state";

vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

const stamp = "2026-12-07T00:00:00.000Z";
const api: Tree = {
  id: "c1",
  name: "API",
  description: null,
  sortOrder: 0,
  createdAt: stamp,
  updatedAt: stamp,
  folders: [
    {
      id: "f1",
      collectionId: "c1",
      parentFolderId: null,
      name: "Users",
      sortOrder: 0,
      createdAt: stamp,
      updatedAt: stamp,
      folders: [],
      requests: [],
    },
  ],
  requests: [
    { id: "r1", name: "Health", method: "GET", sortOrder: 0 },
    { id: "r2", name: "Login", method: "POST", sortOrder: 1 },
  ],
};

const moveItem = vi.fn(() => Promise.resolve(true));

/** Puts `element` under the pointer, `height` px tall from y = 100. */
function hover(element: HTMLElement) {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 200, 20));
  document.elementFromPoint = vi.fn(() => element);
}

function drag(row: HTMLElement, targetY: number) {
  fireEvent.pointerDown(row, { button: 0, clientX: 5, clientY: 5 });
  act(() => {
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 5, clientY: targetY }));
  });
}

function drop(targetY: number) {
  act(() => {
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 5, clientY: targetY }));
  });
}

describe("CollectionTree drag and drop", () => {
  beforeEach(() => {
    moveItem.mockClear();
    useCollectionsStore.setState({ collections: [api], error: null, moveItem });
    useTabsStore.setState({ tabs: [], activeTabId: null });
    useTreeState.setState({ expanded: new Set(["c1"]), renaming: null });
  });

  afterEach(() => {
    cleanup();
  });

  it("reorders a request after a sibling, with a line under it while dragging", async () => {
    render(<CollectionTree />);
    const login = screen.getByRole("treeitem", { name: "Login" });
    hover(login);
    drag(screen.getByRole("treeitem", { name: "Health" }), 118);
    expect(login.className).toContain("after:bg-primary");
    expect(screen.getByTestId("drag-preview").textContent).toBe("Health");
    drop(118);
    expect(moveItem).toHaveBeenCalledWith({
      kind: "request",
      id: "r1",
      targetCollectionId: "c1",
      targetFolderId: null,
      index: 1,
    });
    await vi.waitFor(() => {
      expect(useTreeState.getState().expanded.has("c1")).toBe(true);
    });
  });

  it("moves a request into a folder and expands it", async () => {
    render(<CollectionTree />);
    const users = screen.getByRole("treeitem", { name: "Users" });
    hover(users);
    drag(screen.getByRole("treeitem", { name: "Login" }), 104);
    expect(users.className).toContain("ring-primary/60");
    drop(104);
    expect(moveItem).toHaveBeenCalledWith(
      expect.objectContaining({ id: "r2", targetFolderId: "f1", index: 0 }),
    );
    await vi.waitFor(() => {
      expect(useTreeState.getState().expanded.has("f1")).toBe(true);
    });
  });

  it("shows nothing and moves nothing for a drop that changes nothing", () => {
    render(<CollectionTree />);
    const health = screen.getByRole("treeitem", { name: "Health" });
    hover(screen.getByRole("treeitem", { name: "Login" }));
    drag(health, 102); // before Login = where Health already is
    expect(screen.getByRole("treeitem", { name: "Login" }).className).not.toContain("bg-primary");
    drop(102);
    expect(moveItem).not.toHaveBeenCalled();
  });

  it("does not open a request when it was dragged", () => {
    const openSavedRequest = vi.fn(() => Promise.resolve(true));
    useTabsStore.setState({ openSavedRequest });
    render(<CollectionTree />);
    const health = screen.getByRole("treeitem", { name: "Health" });
    hover(screen.getByRole("treeitem", { name: "Login" }));
    drag(health, 118);
    drop(118);
    fireEvent.click(health);
    expect(openSavedRequest).not.toHaveBeenCalled();
  });

  it("does not drag collections", () => {
    render(<CollectionTree />);
    hover(screen.getByRole("treeitem", { name: "Users" }));
    drag(screen.getByRole("treeitem", { name: "API" }), 110);
    expect(screen.queryByTestId("drag-preview")).toBeNull();
  });
});
