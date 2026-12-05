import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useEnvironmentsStore } from "@/features/environments/store";
import { useHistoryStore } from "@/features/history/store";
import { IpcError } from "@/lib/ipc/errors";
import type { HttpResponse } from "@/lib/ipc/schemas/http";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";

import { PERSIST_DELAY_MS, selectTabExecution, useTabsStore } from "./store";

const httpIpc = vi.hoisted(() => ({
  newExecutionId: vi.fn(),
  executeRequest: vi.fn(),
  cancelRequest: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/http", () => httpIpc);

const tabsIpc = vi.hoisted(() => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));
vi.mock("@/lib/ipc/commands/tabs", () => tabsIpc);

const historyIpc = vi.hoisted(() => ({
  listHistory: vi.fn(),
  getHistoryEntry: vi.fn(),
  deleteHistoryEntry: vi.fn(),
  clearHistory: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/history", () => historyIpc);

vi.mock("@/lib/ipc/commands/collections", () => ({
  listCollections: vi.fn(),
  getSavedRequest: vi.fn(),
  saveRequest: vi.fn(),
}));

const networkError = new IpcError({
  code: "network",
  message: "Could not connect to the server.",
  details: { kind: "connect" },
});
const cancelledError = new IpcError({ code: "cancelled", message: "The request was cancelled." });

function response(executionId: string, status = 200): HttpResponse {
  return {
    executionId,
    status,
    statusText: "OK",
    headers: [],
    contentType: "text/plain",
    body: { kind: "text", text: "hi", truncated: false },
    sizeBytes: 2,
    durationMs: 3,
    unresolvedVariables: [],
    tlsVerificationDisabled: false,
    historyEntryId: "h1",
  };
}

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function state() {
  return useTabsStore.getState();
}

function execution(id: string) {
  return selectTabExecution(state(), id);
}

let ids = 0;

describe("tab execution", () => {
  let tabId = "";

  beforeEach(async () => {
    vi.useFakeTimers();
    for (const mock of [
      ...Object.values(httpIpc),
      ...Object.values(tabsIpc),
      ...Object.values(historyIpc),
    ]) {
      mock.mockReset();
    }
    ids = 0;
    httpIpc.newExecutionId.mockImplementation(() => `e${++ids}`);
    httpIpc.cancelRequest.mockResolvedValue(undefined);
    tabsIpc.loadTabs.mockResolvedValue([]);
    tabsIpc.saveTabs.mockResolvedValue(undefined);
    historyIpc.listHistory.mockResolvedValue([]);
    useTabsStore.setState({
      tabs: [],
      activeTabId: null,
      executions: {},
      status: "idle",
      error: null,
    });
    useEnvironmentsStore.setState({ environments: [] });
    useHistoryStore.setState({ entries: [], status: "idle", hasMore: false, error: null });
    await state().load();
    tabId = state().openDraft({ ...createEmptyDraft(), url: "https://x" }, "T");
    await vi.advanceTimersByTimeAsync(PERSIST_DELAY_MS);
    tabsIpc.saveTabs.mockClear();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("is idle by default", () => {
    expect(execution(tabId)).toEqual({
      status: "idle",
      executionId: null,
      response: null,
      error: null,
      savedPath: null,
    });
  });

  it("sends the current draft with the active environment", async () => {
    useEnvironmentsStore.setState({
      environments: [{ id: "env1", groupId: null, name: "Dev", isActive: true, variables: [] }],
    });
    const call = deferred<HttpResponse>();
    httpIpc.executeRequest.mockReturnValue(call.promise);

    const sending = state().send(tabId);
    expect(execution(tabId)).toMatchObject({ status: "sending", executionId: "e1" });
    expect(httpIpc.executeRequest).toHaveBeenCalledWith({
      executionId: "e1",
      request: { ...createEmptyDraft(), url: "https://x" },
      environmentId: "env1",
      requestId: null,
    });

    call.resolve(response("e1"));
    await sending;
    expect(execution(tabId)).toEqual({
      status: "done",
      executionId: null,
      response: response("e1"),
      error: null,
      savedPath: null,
    });
  });

  it("passes null without an active environment and the linked request id", async () => {
    useTabsStore.setState({
      tabs: state().tabs.map((tab) => ({ ...tab, requestId: "r1" })),
    });
    httpIpc.executeRequest.mockResolvedValue(response("e1"));
    await state().send(tabId);
    expect(httpIpc.executeRequest).toHaveBeenCalledWith(
      expect.objectContaining({ environmentId: null, requestId: "r1" }),
    );
  });

  it("keeps the previous response while sending, clears it on error", async () => {
    httpIpc.executeRequest.mockResolvedValueOnce(response("e1"));
    await state().send(tabId);

    const call = deferred<HttpResponse>();
    httpIpc.executeRequest.mockReturnValue(call.promise);
    const sending = state().send(tabId);
    expect(execution(tabId).response).toEqual(response("e1"));

    call.reject(networkError);
    await sending;
    expect(execution(tabId)).toEqual({
      status: "error",
      executionId: null,
      response: null,
      error: networkError.appError,
      savedPath: null,
    });
  });

  it("maps a cancelled error from Rust to cancelled", async () => {
    httpIpc.executeRequest.mockRejectedValue(cancelledError);
    await state().send(tabId);
    expect(execution(tabId).status).toBe("cancelled");
  });

  it("sending again cancels the first and ignores its late result", async () => {
    const first = deferred<HttpResponse>();
    const second = deferred<HttpResponse>();
    httpIpc.executeRequest.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const one = state().send(tabId);
    const two = state().send(tabId);
    expect(httpIpc.cancelRequest).toHaveBeenCalledWith("e1");

    second.resolve(response("e2", 201));
    await two;
    first.resolve(response("e1"));
    await one;
    expect(execution(tabId)).toMatchObject({ status: "done", response: response("e2", 201) });
  });

  it("cancel applies at once and drops a late success", async () => {
    const call = deferred<HttpResponse>();
    httpIpc.executeRequest.mockReturnValue(call.promise);
    const sending = state().send(tabId);

    await state().cancel(tabId);
    expect(execution(tabId)).toMatchObject({ status: "cancelled", executionId: null });
    expect(httpIpc.cancelRequest).toHaveBeenCalledWith("e1");

    call.resolve(response("e1"));
    await sending;
    expect(execution(tabId).status).toBe("cancelled");
    expect(execution(tabId).response).toBeNull();
  });

  it("cancel is a no-op when not sending, and a failing cancel sets error", async () => {
    await state().cancel(tabId);
    expect(httpIpc.cancelRequest).not.toHaveBeenCalled();

    httpIpc.executeRequest.mockReturnValue(deferred<HttpResponse>().promise);
    void state().send(tabId);
    httpIpc.cancelRequest.mockRejectedValue(networkError);
    await state().cancel(tabId);
    expect(execution(tabId).status).toBe("cancelled");
    expect(state().error?.code).toBe("network");
  });

  it("closing a sending tab cancels it and leaves no entry", async () => {
    const call = deferred<HttpResponse>();
    httpIpc.executeRequest.mockReturnValue(call.promise);
    const sending = state().send(tabId);

    state().closeTab(tabId);
    expect(httpIpc.cancelRequest).toHaveBeenCalledWith("e1");
    call.resolve(response("e1"));
    await sending;
    expect(state().executions).toEqual({});
  });

  it("reloads history after a result only when history was loaded", async () => {
    httpIpc.executeRequest.mockResolvedValue(response("e1"));
    await state().send(tabId);
    expect(historyIpc.listHistory).not.toHaveBeenCalled();

    useHistoryStore.setState({ status: "ready" });
    await state().send(tabId);
    expect(historyIpc.listHistory).toHaveBeenCalledTimes(1);

    httpIpc.executeRequest.mockRejectedValue(networkError);
    await state().send(tabId);
    expect(historyIpc.listHistory).toHaveBeenCalledTimes(2);

    httpIpc.executeRequest.mockRejectedValue(cancelledError);
    await state().send(tabId);
    expect(historyIpc.listHistory).toHaveBeenCalledTimes(2);
  });

  it("does not trigger tabs_save", async () => {
    httpIpc.executeRequest.mockResolvedValue(response("e1"));
    await state().send(tabId);
    await vi.advanceTimersByTimeAsync(PERSIST_DELAY_MS * 2);
    expect(tabsIpc.saveTabs).not.toHaveBeenCalled();
  });

  it("ignores unknown tabs", async () => {
    await state().send("missing");
    expect(httpIpc.executeRequest).not.toHaveBeenCalled();
  });
});
