import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useTabsStore } from "@/features/tabs/store";
import { IpcError } from "@/lib/ipc/errors";
import type { RequestExample } from "@/lib/ipc/schemas/example";
import type { HttpResponse } from "@/lib/ipc/schemas/http";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";
import { useToastStore } from "@/lib/toast";

import { exampleBlocker } from "./blocker";
import { ExamplesList } from "./examples-list";
import { SaveExampleButton } from "./save-example-button";
import { useExamplesStore } from "./store";

const ipc = vi.hoisted(() => ({
  listExamples: vi.fn(),
  createExample: vi.fn(),
  renameExample: vi.fn(),
  deleteExample: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/examples", () => ipc);
vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

const stamp = "2026-12-20T10:00:00.000Z";
function example(id: string, name: string, statusCode = 200): RequestExample {
  return {
    id,
    requestId: "r1",
    name,
    statusCode,
    statusText: "OK",
    headers: [{ key: "content-type", value: "application/json" }],
    contentType: "application/json",
    body: '{"id":1}',
    sortOrder: 0,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

function response(overrides: Partial<HttpResponse> = {}): HttpResponse {
  return {
    executionId: "e1",
    status: 201,
    statusText: "Created",
    headers: [{ key: "content-type", value: "application/json" }],
    contentType: "application/json",
    body: { kind: "text", text: '{"id":7}', truncated: false },
    sizeBytes: 8,
    durationMs: 12,
    unresolvedVariables: [],
    tlsVerificationDisabled: false,
    historyEntryId: null,
    ...overrides,
  };
}

function lastToast() {
  return useToastStore.getState().toasts.at(-1);
}

describe("examples", () => {
  beforeEach(() => {
    for (const mock of Object.values(ipc)) mock.mockReset();
    useExamplesStore.setState({ byRequest: {} });
    useToastStore.setState({ toasts: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it("explains when a response can't be kept", () => {
    expect(exampleBlocker(null, response())).toMatch(/Save the request first/);
    expect(exampleBlocker("r1", response({ body: { kind: "binary" } }))).toMatch(/Binary/);
    expect(
      exampleBlocker("r1", response({ body: { kind: "text", text: "x", truncated: true } })),
    ).toMatch(/too large/);
    expect(exampleBlocker("r1", response())).toBeNull();
  });

  it("saves the shown response of a saved request as an example", async () => {
    useTabsStore.setState({
      tabs: [
        {
          id: "t1",
          requestId: "r1",
          collectionId: "c1",
          folderId: null,
          title: "Create",
          draft: createEmptyDraft(),
          savedDraft: createEmptyDraft(),
        },
      ],
    });
    ipc.createExample.mockResolvedValueOnce(example("x1", "201 Created", 201));
    render(<SaveExampleButton tabId="t1" response={response()} disabled={false} />);
    await userEvent.click(screen.getByRole("button", { name: "Save as example" }));
    expect(ipc.createExample).toHaveBeenCalledWith({
      requestId: "r1",
      name: "201 Created",
      statusCode: 201,
      statusText: "Created",
      headers: [{ key: "content-type", value: "application/json" }],
      contentType: "application/json",
      body: '{"id":7}',
    });
    expect(useExamplesStore.getState().byRequest.r1).toHaveLength(1);
    expect(lastToast()).toMatchObject({ kind: "success", title: "Saved as example" });
  });

  it("disables saving for an unsaved request", () => {
    useTabsStore.setState({
      tabs: [
        {
          id: "t2",
          requestId: null,
          collectionId: null,
          folderId: null,
          title: "Scratch",
          draft: createEmptyDraft(),
          savedDraft: null,
        },
      ],
    });
    render(<SaveExampleButton tabId="t2" response={response()} disabled={false} />);
    expect(screen.getByRole("button", { name: "Save as example" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("asks to save the request before listing examples", () => {
    render(<ExamplesList requestId={null} />);
    expect(screen.getByText(/Save the request to keep example responses/)).toBeDefined();
    expect(ipc.listExamples).not.toHaveBeenCalled();
  });

  it("loads, opens, renames, and deletes examples", async () => {
    ipc.listExamples.mockResolvedValueOnce([
      example("x1", "200 OK"),
      example("x2", "Not found", 404),
    ]);
    render(<ExamplesList requestId="r1" />);
    const list = await screen.findByRole("list", { name: "Saved examples" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual(["200200 OK", "404Not found"]);

    await userEvent.click(within(list).getByRole("listitem", { name: "200 OK" }));
    const viewer = await screen.findByRole("dialog");
    expect(within(viewer).getByRole("textbox", { name: "Example body" }).textContent).toContain(
      '"id": 1',
    );
    await userEvent.click(within(viewer).getByRole("button", { name: "Close" }));

    ipc.renameExample.mockResolvedValueOnce(example("x1", "Found"));
    await userEvent.click(screen.getByRole("button", { name: "200 OK actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename…" }));
    const field = await screen.findByRole("textbox", { name: "Example name" });
    await userEvent.clear(field);
    await userEvent.type(field, "Found{Enter}");
    expect(ipc.renameExample).toHaveBeenCalledWith("x1", "Found");
    expect(await screen.findByRole("listitem", { name: "Found" })).toBeDefined();

    ipc.deleteExample.mockResolvedValueOnce(undefined);
    await userEvent.click(screen.getByRole("button", { name: "Not found actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(ipc.deleteExample).toHaveBeenCalledWith("x2");
    expect(screen.queryByRole("listitem", { name: "Not found" })).toBeNull();
  });

  it("reports failures as notifications", async () => {
    ipc.createExample.mockRejectedValueOnce(
      new IpcError({ code: "validation", message: "The response is too large." }),
    );
    const saved = await useExamplesStore.getState().create({
      requestId: "r1",
      name: "x",
      statusCode: 200,
      statusText: null,
      headers: [],
      contentType: null,
      body: "",
    });
    expect(saved).toBeNull();
    expect(lastToast()).toMatchObject({
      kind: "error",
      title: "Couldn't save the example",
      detail: "The response is too large.",
    });
  });
});
