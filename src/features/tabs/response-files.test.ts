import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IpcError } from "@/lib/ipc/errors";
import type { HttpResponse } from "@/lib/ipc/schemas/http";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";

import { selectTabExecution, suggestedFileName, useTabsStore } from "./store";

const dialog = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => dialog);

const responseIpc = vi.hoisted(() => ({ saveResponseBody: vi.fn(), revealSavedFile: vi.fn() }));
vi.mock("@/lib/ipc/commands/response", () => responseIpc);

const httpIpc = vi.hoisted(() => ({
  newExecutionId: vi.fn(),
  executeRequest: vi.fn(),
  cancelRequest: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/http", () => httpIpc);

const tabsIpc = vi.hoisted(() => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));
vi.mock("@/lib/ipc/commands/tabs", () => tabsIpc);

vi.mock("@/lib/ipc/commands/collections", () => ({
  listCollections: vi.fn(),
  getSavedRequest: vi.fn(),
  saveRequest: vi.fn(),
}));

const notFound = new IpcError({
  code: "not_found",
  message: "The response body is no longer available. Send the request again.",
});
const ioError = new IpcError({ code: "io", message: "The response body could not be saved." });

function response(
  executionId: string,
  contentType: string | null = "application/json",
): HttpResponse {
  return {
    executionId,
    status: 200,
    statusText: "OK",
    headers: [],
    contentType,
    body: { kind: "binary" },
    sizeBytes: 10,
    durationMs: 1,
    unresolvedVariables: [],
    tlsVerificationDisabled: false,
    historyEntryId: null,
  };
}

function state() {
  return useTabsStore.getState();
}

function execution(id: string) {
  return selectTabExecution(state(), id);
}

let ids = 0;

describe("suggestedFileName", () => {
  it("maps content types to extensions", () => {
    const name = (contentType: string | null) => suggestedFileName({ contentType });
    expect(name("application/json; charset=utf-8")).toBe("response.json");
    expect(name("application/problem+json")).toBe("response.json");
    expect(name("TEXT/HTML")).toBe("response.html");
    expect(name("text/plain")).toBe("response.txt");
    expect(name("image/jpeg")).toBe("response.jpg");
    expect(name("application/pdf")).toBe("response.pdf");
    expect(name("application/octet-stream")).toBe("response.bin");
    expect(name(null)).toBe("response.bin");
  });
});

describe("response files", () => {
  let tabId = "";

  async function sendWith(result: HttpResponse) {
    httpIpc.executeRequest.mockResolvedValueOnce(result);
    await state().send(tabId);
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    for (const mock of [
      dialog.save,
      ...Object.values(responseIpc),
      ...Object.values(httpIpc),
      ...Object.values(tabsIpc),
    ]) {
      mock.mockReset();
    }
    ids = 0;
    httpIpc.newExecutionId.mockImplementation(() => `e${++ids}`);
    httpIpc.cancelRequest.mockResolvedValue(undefined);
    tabsIpc.loadTabs.mockResolvedValue([]);
    tabsIpc.saveTabs.mockResolvedValue(undefined);
    useTabsStore.setState({
      tabs: [],
      activeTabId: null,
      executions: {},
      status: "idle",
      error: null,
    });
    await state().load();
    tabId = state().openDraft(createEmptyDraft(), "T");
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("does nothing without a response", async () => {
    await expect(state().saveResponseBody(tabId)).resolves.toBeNull();
    expect(dialog.save).not.toHaveBeenCalled();
  });

  it("a cancelled dialog is not an error", async () => {
    await sendWith(response("e1"));
    dialog.save.mockResolvedValue(null);
    await expect(state().saveResponseBody(tabId)).resolves.toBeNull();
    expect(dialog.save).toHaveBeenCalledWith({ defaultPath: "response.json" });
    expect(responseIpc.saveResponseBody).not.toHaveBeenCalled();
    expect(state().error).toBeNull();
  });

  it("saves, records savedPath, and reveals it", async () => {
    await sendWith(response("e1"));
    dialog.save.mockResolvedValue("/Users/x/response.json");
    const saved = { savedPath: "/Users/x/response.json", bytesWritten: 10 };
    responseIpc.saveResponseBody.mockResolvedValue(saved);

    await expect(state().saveResponseBody(tabId)).resolves.toEqual(saved);
    expect(responseIpc.saveResponseBody).toHaveBeenCalledWith("e1", "/Users/x/response.json");
    expect(execution(tabId).savedPath).toBe("/Users/x/response.json");

    responseIpc.revealSavedFile.mockResolvedValue(undefined);
    await expect(state().revealSavedResponse(tabId)).resolves.toBe(true);
    expect(responseIpc.revealSavedFile).toHaveBeenCalledWith("e1");
  });

  it("does not attach savedPath to a newer response", async () => {
    await sendWith(response("e1"));
    dialog.save.mockResolvedValue("/x/a.json");
    let finish: (value: unknown) => void = () => undefined;
    responseIpc.saveResponseBody.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const saving = state().saveResponseBody(tabId);
    await vi.waitFor(() => {
      expect(responseIpc.saveResponseBody).toHaveBeenCalled();
    });
    await sendWith(response("e2"));
    finish({ savedPath: "/x/a.json", bytesWritten: 10 });
    await saving;
    expect(execution(tabId).response?.executionId).toBe("e2");
    expect(execution(tabId).savedPath).toBeNull();
  });

  it("keeps savedPath on cancel and clears it on the next result", async () => {
    await sendWith(response("e1"));
    dialog.save.mockResolvedValue("/x/a.json");
    responseIpc.saveResponseBody.mockResolvedValue({ savedPath: "/x/a.json", bytesWritten: 1 });
    await state().saveResponseBody(tabId);

    httpIpc.executeRequest.mockReturnValueOnce(new Promise(() => undefined));
    void state().send(tabId);
    expect(execution(tabId).savedPath).toBe("/x/a.json");
    await state().cancel(tabId);
    expect(execution(tabId).savedPath).toBe("/x/a.json");

    await sendWith(response("e3"));
    expect(execution(tabId).savedPath).toBeNull();
  });

  it("save failures set error", async () => {
    await sendWith(response("e1"));
    dialog.save.mockResolvedValue("/x/a.json");
    responseIpc.saveResponseBody.mockRejectedValue(notFound);
    await expect(state().saveResponseBody(tabId)).resolves.toBeNull();
    expect(state().error?.code).toBe("not_found");
    expect(execution(tabId).savedPath).toBeNull();
  });

  it("reveal: nothing saved, not_found clears savedPath, other errors keep it", async () => {
    await expect(state().revealSavedResponse(tabId)).resolves.toBe(false);
    expect(responseIpc.revealSavedFile).not.toHaveBeenCalled();

    await sendWith(response("e1"));
    dialog.save.mockResolvedValue("/x/a.json");
    responseIpc.saveResponseBody.mockResolvedValue({ savedPath: "/x/a.json", bytesWritten: 1 });
    await state().saveResponseBody(tabId);

    responseIpc.revealSavedFile.mockRejectedValueOnce(ioError);
    await expect(state().revealSavedResponse(tabId)).resolves.toBe(false);
    expect(state().error?.code).toBe("io");
    expect(execution(tabId).savedPath).toBe("/x/a.json");

    responseIpc.revealSavedFile.mockRejectedValueOnce(
      new IpcError({ code: "not_found", message: "The saved file was not found." }),
    );
    await expect(state().revealSavedResponse(tabId)).resolves.toBe(false);
    expect(execution(tabId).savedPath).toBeNull();
  });
});
