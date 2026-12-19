import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCollectionsStore } from "@/features/collections/store";

import { ImportExportPage } from "./import-export-page";

const postmanFiles = vi.hoisted(() => ({
  importFile: vi.fn(() => Promise.resolve()),
  exportFile: vi.fn(() => Promise.resolve()),
}));
const openApiFiles = vi.hoisted(() => ({
  importFile: vi.fn(() => Promise.resolve()),
  exportFile: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/features/import-export/postman-files", () => ({ postmanFiles }));
vi.mock("@/features/import-export/openapi-files", () => ({ openApiFiles }));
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

/** The Postman and OpenAPI buttons named `name`, in page order. */
function pair(name: string): [HTMLElement, HTMLElement] {
  const [postman, openapi] = screen.getAllByRole("button", { name });
  if (!postman || !openapi) throw new Error(`expected two ${name} buttons`);
  return [postman, openapi];
}

describe("ImportExportPage", () => {
  beforeEach(() => {
    for (const mock of [...Object.values(postmanFiles), ...Object.values(openApiFiles)]) {
      mock.mockClear();
    }
    useCollectionsStore.setState({
      collections: [collection("c1", "Store"), collection("c2", "Billing")],
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("imports from Postman and from OpenAPI", async () => {
    render(<ImportExportPage />);
    expect(screen.getByRole("heading", { name: "Import & export" })).toBeDefined();
    const [postman, openapi] = pair("Import…");
    await userEvent.click(postman);
    expect(postmanFiles.importFile).toHaveBeenCalledTimes(1);
    await userEvent.click(openapi);
    expect(openApiFiles.importFile).toHaveBeenCalledTimes(1);
  });

  it("exports the chosen collection, the first one by default", async () => {
    render(<ImportExportPage />);
    const [postman, openapi] = pair("Export…");
    await userEvent.click(postman);
    expect(postmanFiles.exportFile).toHaveBeenLastCalledWith("c1");

    await userEvent.click(screen.getByRole("button", { name: "Collection to export as OpenAPI" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Billing" }));
    await userEvent.click(openapi);
    expect(openApiFiles.exportFile).toHaveBeenLastCalledWith("c2");
    // Each card keeps its own choice.
    await userEvent.click(postman);
    expect(postmanFiles.exportFile).toHaveBeenLastCalledWith("c1");
  });

  it("says when there is nothing to export", () => {
    useCollectionsStore.setState({ collections: [] });
    render(<ImportExportPage />);
    expect(screen.getAllByText("No collections yet")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Export…" })).toBeNull();
  });
});
