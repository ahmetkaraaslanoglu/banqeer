import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCollectionsStore } from "@/features/collections/store";

import { ImportExportPage } from "./import-export-page";

const postmanFiles = vi.hoisted(() => ({
  importFile: vi.fn(() => Promise.resolve()),
  exportFile: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/features/import-export/postman-files", () => ({ postmanFiles }));
vi.mock("@/lib/ipc/commands/collections", () => ({}));

const stamp = "2026-12-12T10:00:00.000Z";
function collection(id: string, name: string) {
  return {
    id,
    name,
    description: null,
    sortOrder: 0,
    createdAt: stamp,
    updatedAt: stamp,
    folders: [],
    requests: [],
  };
}

describe("ImportExportPage", () => {
  beforeEach(() => {
    postmanFiles.importFile.mockClear();
    postmanFiles.exportFile.mockClear();
    useCollectionsStore.setState({
      collections: [collection("c1", "Store"), collection("c2", "Billing")],
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("imports a Postman collection", async () => {
    render(<ImportExportPage />);
    expect(screen.getByRole("heading", { name: "Import & export" })).toBeDefined();
    await userEvent.click(screen.getByRole("button", { name: "Import…" }));
    expect(postmanFiles.importFile).toHaveBeenCalledTimes(1);
  });

  it("exports the chosen collection, the first one by default", async () => {
    render(<ImportExportPage />);
    await userEvent.click(screen.getByRole("button", { name: "Export…" }));
    expect(postmanFiles.exportFile).toHaveBeenLastCalledWith("c1");

    await userEvent.click(screen.getByRole("button", { name: "Collection to export" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Billing" }));
    await userEvent.click(screen.getByRole("button", { name: "Export…" }));
    expect(postmanFiles.exportFile).toHaveBeenLastCalledWith("c2");
  });

  it("says when there is nothing to export", () => {
    useCollectionsStore.setState({ collections: [] });
    render(<ImportExportPage />);
    expect(screen.getByText("No collections yet")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Export…" })).toBeNull();
  });
});
