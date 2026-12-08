import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CollectionTree } from "@/features/collections/collection-tree";
import { useCollectionsStore } from "@/features/collections/store";
import { useTreeState } from "@/features/collections/tree-state";
import type { CollectionTree as Tree } from "@/lib/ipc/schemas/collection";

import { useToastStore } from "@/lib/toast";

import { useImportExportState } from "./import-export-state";

vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

const stamp = "2026-12-07T10:00:00.000Z";
const api: Tree = {
  id: "c1",
  name: "Public API",
  description: null,
  sortOrder: 0,
  createdAt: stamp,
  updatedAt: stamp,
  folders: [],
  requests: [],
};

const exportCollection = vi.fn<(id: string) => Promise<string | null>>();
const importCollection = vi.fn<() => Promise<Tree | null>>();

describe("collection import / export", () => {
  beforeEach(() => {
    exportCollection.mockReset();
    importCollection.mockReset();
    useCollectionsStore.setState({
      collections: [api],
      error: null,
      exportCollection,
      importCollection,
    });
    useTreeState.setState({ expanded: new Set() });
    useImportExportState.setState({ curlDialogOpen: false, exporting: null });
    useToastStore.setState({ toasts: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it("offers new, import collection, and import cURL in the header menu", async () => {
    render(<CollectionTree />);
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "New collection",
      "Import collection…",
      "Import cURL…",
    ]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Import cURL…" }));
    expect(useImportExportState.getState().curlDialogOpen).toBe(true);
  });

  it("imports a collection, expands it, and says so", async () => {
    const imported = { ...api, id: "c2", name: "Imported API" };
    importCollection.mockResolvedValue(imported);
    render(<CollectionTree />);
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Import collection…" }));
    expect(importCollection).toHaveBeenCalled();
    expect(useTreeState.getState().expanded.has("c2")).toBe(true);
    await vi.waitFor(() => {
      expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
        kind: "success",
        title: "Collection imported",
        detail: "Imported API",
      });
    });
  });

  it("says nothing when the import is cancelled", async () => {
    importCollection.mockResolvedValue(null);
    render(<CollectionTree />);
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Import collection…" }));
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it("imports from the empty state", async () => {
    useCollectionsStore.setState({ collections: [] });
    importCollection.mockResolvedValue(null);
    render(<CollectionTree />);
    await userEvent.click(screen.getByRole("button", { name: "Import collection" }));
    expect(importCollection).toHaveBeenCalled();
  });

  it("exports after the auth warning; Cancel keeps it", async () => {
    exportCollection.mockResolvedValue("/Users/me/Desktop/public-api.banqeer.json");
    render(<CollectionTree />);
    const openExport = async () => {
      await userEvent.click(screen.getByRole("button", { name: "Public API actions" }));
      await userEvent.click(screen.getByRole("menuitem", { name: "Export…" }));
    };

    await openExport();
    const dialog = screen.getByRole("alertdialog", { name: "Export Public API?" });
    expect(dialog.textContent).toContain("auth values such as tokens and passwords");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(exportCollection).not.toHaveBeenCalled();

    await openExport();
    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(exportCollection).toHaveBeenCalledWith("c1");
    await vi.waitFor(() => {
      expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
        kind: "success",
        title: "Collection exported",
        detail: "public-api.banqeer.json",
      });
    });
  });
});
