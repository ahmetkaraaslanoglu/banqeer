import { beforeEach, describe, expect, it, vi } from "vitest";

import { useEnvironmentsStore } from "@/features/environments/store";
import { IpcError } from "@/lib/ipc/errors";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";

import { IMPORTED, useTabsStore } from "./store";

const curlIpc = vi.hoisted(() => ({ importCurl: vi.fn(), exportCurl: vi.fn() }));
vi.mock("@/lib/ipc/commands/curl", () => curlIpc);

const tabsIpc = vi.hoisted(() => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));
vi.mock("@/lib/ipc/commands/tabs", () => tabsIpc);

vi.mock("@/lib/ipc/commands/collections", () => ({
  listCollections: vi.fn(),
  getSavedRequest: vi.fn(),
  saveRequest: vi.fn(),
}));

const parseError = new IpcError({ code: "parse", message: "The text is not a cURL command." });

function state() {
  return useTabsStore.getState();
}

function importedDraft() {
  return { ...createEmptyDraft(), method: "POST" as const, url: "https://api.example.com/items" };
}

describe("cURL tab actions", () => {
  beforeEach(async () => {
    for (const mock of [...Object.values(curlIpc), ...Object.values(tabsIpc)]) {
      mock.mockReset();
    }
    tabsIpc.loadTabs.mockResolvedValue([]);
    tabsIpc.saveTabs.mockResolvedValue(undefined);
    useEnvironmentsStore.setState({ environments: [] });
    useTabsStore.setState({
      tabs: [],
      activeTabId: null,
      executions: {},
      status: "idle",
      error: null,
    });
    await state().load();
  });

  it("openFromCurl opens an active scratch tab and returns the warnings", async () => {
    const draft = importedDraft();
    curlIpc.importCurl.mockResolvedValue({ draft, warnings: ["Ignored option -o."] });

    const result = await state().openFromCurl("curl -X POST https://api.example.com/items");

    expect(curlIpc.importCurl).toHaveBeenCalledWith("curl -X POST https://api.example.com/items");
    expect(result?.warnings).toEqual(["Ignored option -o."]);
    const tab = state().tabs[0];
    expect(tab?.id).toBe(result?.tabId);
    expect(state().activeTabId).toBe(result?.tabId);
    expect(tab).toMatchObject({ title: IMPORTED, requestId: null, savedDraft: null, draft });
  });

  it("openFromCurl sets the error and opens nothing on failure", async () => {
    curlIpc.importCurl.mockRejectedValue(parseError);

    await expect(state().openFromCurl("ls -la")).resolves.toBeNull();
    expect(state().tabs).toHaveLength(0);
    expect(state().error?.code).toBe("parse");
  });

  it("exportTabAsCurl passes the current draft and the active environment", async () => {
    useEnvironmentsStore.setState({
      environments: [{ id: "env1", groupId: null, name: "Dev", isActive: true, variables: [] }],
    });
    const tabId = state().newTab();
    const draft = importedDraft();
    state().updateDraft(tabId, draft);
    curlIpc.exportCurl.mockResolvedValue("curl -X POST 'https://api.example.com/items'");

    await expect(state().exportTabAsCurl(tabId, true)).resolves.toBe(
      "curl -X POST 'https://api.example.com/items'",
    );
    expect(curlIpc.exportCurl).toHaveBeenCalledWith({
      request: draft,
      environmentId: "env1",
      resolveVariables: true,
    });
  });

  it("exportTabAsCurl without an active environment passes null", async () => {
    const tabId = state().newTab();
    curlIpc.exportCurl.mockResolvedValue("curl ''");

    await state().exportTabAsCurl(tabId, false);
    expect(curlIpc.exportCurl).toHaveBeenCalledWith({
      request: createEmptyDraft(),
      environmentId: null,
      resolveVariables: false,
    });
  });

  it("exportTabAsCurl returns null for an unknown tab or a failure", async () => {
    await expect(state().exportTabAsCurl("missing", false)).resolves.toBeNull();
    expect(curlIpc.exportCurl).not.toHaveBeenCalled();

    const tabId = state().newTab();
    curlIpc.exportCurl.mockRejectedValue(
      new IpcError({ code: "not_found", message: "The environment was not found." }),
    );
    await expect(state().exportTabAsCurl(tabId, true)).resolves.toBeNull();
    expect(state().error?.code).toBe("not_found");
  });

  it("applyCurl replaces the tab's draft in place and returns the warnings", async () => {
    const tabId = state().newTab();
    const draft = importedDraft();
    curlIpc.importCurl.mockResolvedValue({ draft, warnings: ["Ignored option -L."] });

    await expect(
      state().applyCurl(tabId, "curl -L https://api.example.com/items"),
    ).resolves.toEqual({ warnings: ["Ignored option -L."] });
    expect(state().tabs).toHaveLength(1);
    expect(state().tabs[0]?.draft).toEqual(draft);
  });

  it("applyCurl keeps the draft and sets the error on a parse failure", async () => {
    const tabId = state().newTab();
    const before = state().tabs[0]?.draft;
    curlIpc.importCurl.mockRejectedValue(parseError);

    await expect(state().applyCurl(tabId, "curl '")).resolves.toBeNull();
    expect(state().tabs[0]?.draft).toEqual(before);
    expect(state().error?.code).toBe("parse");
    await expect(state().applyCurl("missing", "curl x")).resolves.toBeNull();
  });
});
