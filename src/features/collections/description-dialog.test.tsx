import { EditorView } from "@codemirror/view";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DescriptionDialog } from "./description-dialog";
import { useCollectionsStore } from "./store";
import { storedDescription } from "./tree";
import { useTreeState } from "./tree-state";

vi.mock("@/lib/ipc/commands/collections", () => ({}));

const stamp = "2026-12-20T10:00:00.000Z";
const folder = {
  id: "f1",
  collectionId: "c1",
  parentFolderId: null,
  name: "Users",
  description: "User endpoints",
  sortOrder: 0,
  createdAt: stamp,
  updatedAt: stamp,
  folders: [],
  requests: [],
};
const tree = {
  id: "c1",
  name: "Store",
  description: null,
  sortOrder: 0,
  createdAt: stamp,
  updatedAt: stamp,
  folders: [folder],
  requests: [],
};

const updateCollection = vi.fn(() => Promise.resolve({ ...tree }));
const setFolderDescription = vi.fn(() => Promise.resolve({ ...folder }));

function type(label: string, text: string) {
  const editor = screen.getByRole("textbox", { name: label });
  const view = EditorView.findFromDOM(editor);
  if (!view) throw new Error("no editor view");
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
}

describe("DescriptionDialog", () => {
  beforeEach(() => {
    updateCollection.mockClear();
    setFolderDescription.mockClear();
    useCollectionsStore.setState({
      collections: [tree],
      error: null,
      updateCollection,
      setFolderDescription,
    });
  });

  afterEach(() => {
    cleanup();
    useTreeState.setState({ describing: null });
  });

  it("finds stored descriptions", () => {
    expect(
      storedDescription([tree], { kind: "folder", id: "f1", name: "Users", collectionId: "c1" }),
    ).toBe("User endpoints");
    expect(storedDescription([tree], { kind: "collection", id: "c1", name: "Store" })).toBe("");
  });

  it("saves a collection description, keeping its name", async () => {
    useTreeState.setState({ describing: { kind: "collection", id: "c1", name: "Store" } });
    render(<DescriptionDialog />);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toHaveProperty("disabled", true);
    type("Description of Store", "The store API.");
    await userEvent.click(save);
    expect(updateCollection).toHaveBeenCalledWith("c1", "Store", "The store API.");
    expect(useTreeState.getState().describing).toBeNull();
  });

  it("clears a folder description and shows errors in the dialog", async () => {
    setFolderDescription.mockResolvedValueOnce(null as never);
    useCollectionsStore.setState({ error: { code: "validation", message: "Too long." } });
    useTreeState.setState({
      describing: { kind: "folder", id: "f1", name: "Users", collectionId: "c1" },
    });
    render(<DescriptionDialog />);
    type("Description of Users", "   ");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(setFolderDescription).toHaveBeenCalledWith("f1", null);
    expect(screen.getByRole("alert").textContent).toBe("Too long.");
    expect(useTreeState.getState().describing).not.toBeNull();
  });
});
