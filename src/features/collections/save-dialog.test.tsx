import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useTabsStore, type Tab } from "@/features/tabs/store";
import type { CollectionTree } from "@/lib/ipc/schemas/collection";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";

import { SaveDialog } from "./save-dialog";
import { useSaveShortcut } from "./save-tab";
import { useCollectionsStore } from "./store";
import { useSaveAs } from "./tree-state";

vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

const stamp = "2026-12-04T10:00:00.000Z";
const collection: CollectionTree = {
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
  requests: [],
};

function scratch(id: string, title = "Untitled request"): Tab {
  return {
    id,
    requestId: null,
    collectionId: null,
    folderId: null,
    title,
    draft: createEmptyDraft(),
    savedDraft: null,
  };
}

const saveTabAs = vi.fn();
const saveTab = vi.fn();
const createCollection = vi.fn();

function Shortcut() {
  useSaveShortcut();
  return <SaveDialog />;
}

describe("Save as", () => {
  beforeEach(() => {
    saveTabAs.mockReset();
    saveTab.mockReset();
    createCollection.mockReset();
    useTabsStore.setState({
      tabs: [scratch("t1")],
      activeTabId: "t1",
      error: null,
      saveTabAs,
      saveTab,
    });
    useCollectionsStore.setState({ collections: [collection], error: null, createCollection });
    useSaveAs.getState().close();
  });
  afterEach(() => {
    cleanup();
  });

  it("opens from Cmd/Ctrl+S for a scratch tab with defaults", () => {
    render(<Shortcut />);
    fireEvent.keyDown(window, { key: "s", metaKey: true });
    const dialog = screen.getByRole("dialog", { name: "Save request" });
    expect(within(dialog).getByRole("textbox", { name: "Name" })).toHaveProperty(
      "value",
      "New request",
    );
    const options = within(dialog).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["API", "Users"]);
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("saves a linked tab in place with Ctrl+S", () => {
    useTabsStore.setState({
      tabs: [{ ...scratch("t1", "Health"), requestId: "r1", collectionId: "c1" }],
    });
    render(<Shortcut />);
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    expect(saveTab).toHaveBeenCalledWith("t1");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("saves into the chosen folder and runs afterSave", async () => {
    saveTabAs.mockResolvedValue({ id: "r1", collectionId: "c1", folderId: "f1" });
    const afterSave = vi.fn();
    render(<SaveDialog />);
    act(() => {
      useSaveAs.getState().open("t1", afterSave);
    });
    const name = screen.getByRole("textbox", { name: "Name" });
    await userEvent.clear(name);
    await userEvent.type(name, " List users ");
    await userEvent.click(screen.getByRole("option", { name: "Users" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saveTabAs).toHaveBeenCalledWith("t1", {
      collectionId: "c1",
      folderId: "f1",
      name: "List users",
    });
    expect(afterSave).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("creates a collection first when there is none", async () => {
    useCollectionsStore.setState({ collections: [] });
    createCollection.mockResolvedValue({ id: "c9" });
    saveTabAs.mockResolvedValue({ id: "r1", collectionId: "c9", folderId: null });
    render(<SaveDialog />);
    act(() => {
      useSaveAs.getState().open("t1");
    });
    expect(screen.queryByRole("listbox")).toBeNull();
    const field = screen.getByRole("textbox", { name: "Collection name" });
    await userEvent.clear(field);
    await userEvent.type(field, "Mine");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(createCollection).toHaveBeenCalledWith("Mine");
    expect(saveTabAs).toHaveBeenCalledWith("t1", {
      collectionId: "c9",
      folderId: null,
      name: "New request",
    });
  });

  it("keeps the dialog open with the error", async () => {
    saveTabAs.mockImplementation(() => {
      useTabsStore.setState({ error: { code: "validation", message: "Name is required." } });
      return Promise.resolve(null);
    });
    const afterSave = vi.fn();
    render(<SaveDialog />);
    act(() => {
      useSaveAs.getState().open("t1", afterSave);
    });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toBe("Name is required.");
    expect(screen.getByRole("dialog")).toBeDefined();
    expect(afterSave).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
