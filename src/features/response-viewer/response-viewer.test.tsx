import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useNavigationStore } from "@/app/navigation";
import { useEnvironmentsStore } from "@/features/environments/store";
import { useUiSettingsStore } from "@/features/settings/ui-store";
import { IDLE_EXECUTION, useTabsStore, type TabExecution } from "@/features/tabs/store";
import { DEFAULT_EDITOR_SETTINGS } from "@/lib/ipc/schemas/settings";
import { useToastStore } from "@/lib/toast";
import type { HttpResponse } from "@/lib/ipc/schemas/http";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";

import { ResponseViewer } from "./response-viewer";
import { statusColor } from "./status-style";

vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

function response(overrides: Partial<HttpResponse> = {}): HttpResponse {
  return {
    executionId: "e1",
    status: 200,
    statusText: "OK",
    headers: [],
    contentType: "application/json",
    body: { kind: "text", text: '{"ok":true}', truncated: false },
    sizeBytes: 1536,
    durationMs: 1250,
    unresolvedVariables: [],
    tlsVerificationDisabled: false,
    historyEntryId: null,
    ...overrides,
  };
}

function show(execution: Partial<TabExecution>) {
  useTabsStore.setState({ executions: { t1: { ...IDLE_EXECUTION, ...execution } } });
  render(<ResponseViewer tabId="t1" />);
}

const lastToast = () => useToastStore.getState().toasts.at(-1);

const bodyText = () => screen.getByRole("textbox", { name: "Response body" }).textContent;

describe("ResponseViewer", () => {
  const saveResponseBody = vi.fn();
  const revealSavedResponse = vi.fn();
  const writeText = vi.fn<(text: string) => Promise<void>>();

  beforeEach(() => {
    useToastStore.setState({ toasts: [] });
    saveResponseBody.mockReset();
    revealSavedResponse.mockReset();
    writeText.mockReset();
    writeText.mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    useTabsStore.setState({ error: null, saveResponseBody, revealSavedResponse });
  });

  afterEach(() => {
    cleanup();
    useTabsStore.setState({ executions: {} });
  });

  it("invites to send when idle", () => {
    show({});
    expect(screen.getByText("Send a request to see the response here.")).toBeDefined();
  });

  it("shows status, time, size, and pretty JSON with a Raw switch", async () => {
    show({ status: "done", response: response() });
    expect(screen.getByTestId("response-status").textContent).toBe("200 OK");
    expect(screen.getByText("1.25 s")).toBeDefined();
    expect(screen.getByText("1.5 KB")).toBeDefined();
    expect(bodyText()).toBe('{  "ok": true}');
    expect(screen.getByRole("button", { name: "Pretty" }).getAttribute("aria-pressed")).toBe(
      "true",
    );

    await userEvent.click(screen.getByRole("button", { name: "Raw" }));
    expect(bodyText()).toBe('{"ok":true}');
  });

  it("shows invalid JSON raw without the switch", () => {
    show({
      status: "done",
      response: response({ body: { kind: "text", text: "{oops", truncated: false } }),
    });
    expect(bodyText()).toBe("{oops");
    expect(screen.queryByRole("group", { name: "Body view" })).toBeNull();
  });

  it("detects JSON without a content type, but not in other types", () => {
    show({
      status: "done",
      response: response({
        contentType: null,
        body: { kind: "text", text: "[1]", truncated: false },
      }),
    });
    expect(screen.getByRole("group", { name: "Body view" })).toBeDefined();
    cleanup();

    show({
      status: "done",
      response: response({
        contentType: "text/html",
        body: { kind: "text", text: "<b>{}</b>", truncated: false },
      }),
    });
    expect(screen.queryByRole("group", { name: "Body view" })).toBeNull();
    expect(bodyText()).toBe("<b>{}</b>");
  });

  it("marks truncated previews, binary and empty bodies, warnings", () => {
    show({
      status: "done",
      response: response({
        body: { kind: "text", text: '{"a":1', truncated: true },
        unresolvedVariables: ["host", "token"],
        tlsVerificationDisabled: true,
      }),
    });
    expect(screen.getByText(/Preview truncated at 2 MB/)).toBeDefined();
    expect(screen.queryByRole("group", { name: "Body view" })).toBeNull();
    expect(screen.getByText("Unresolved variables: host, token")).toBeDefined();
    expect(screen.getByText("TLS verification is off")).toBeDefined();
    cleanup();

    show({ status: "done", response: response({ body: { kind: "binary" } }) });
    expect(screen.getByText(/Binary body \(1.5 KB\), not shown/)).toBeDefined();
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
    cleanup();

    show({
      status: "done",
      response: response({ body: { kind: "text", text: "", truncated: false } }),
    });
    expect(screen.getByText("This response has no body.")).toBeDefined();
  });

  it("lists headers in order with duplicates", async () => {
    show({
      status: "done",
      response: response({
        headers: [
          { key: "set-cookie", value: "a=1" },
          { key: "content-type", value: "application/json" },
          { key: "set-cookie", value: "b=2" },
        ],
      }),
    });
    await userEvent.click(screen.getByRole("tab", { name: /Headers\s*3/ }));
    const table = screen.getByRole("table", { name: "Response headers" });
    const rows = Array.from(table.querySelectorAll("tr")).map((row) => row.textContent);
    expect(rows).toEqual(["set-cookiea=1", "content-typeapplication/json", "set-cookieb=2"]);
    cleanup();

    show({ status: "done", response: response() });
    await userEvent.click(screen.getByRole("tab", { name: /Headers\s*0/ }));
    expect(screen.getByText("No headers.")).toBeDefined();
  });

  it("copies the shown text", async () => {
    show({ status: "done", response: response() });
    await userEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith('{\n  "ok": true\n}');
    expect(screen.getByRole("button", { name: "Copied" })).toBeDefined();

    writeText.mockRejectedValueOnce(new Error("denied"));
    await userEvent.click(screen.getByRole("button", { name: "Raw" }));
    await userEvent.click(screen.getByRole("button", { name: /Cop/ }));
    expect(lastToast()).toMatchObject({ kind: "error", title: "Couldn't copy" });
  });

  it("copies the headers on the Headers tab, without save actions there", async () => {
    show({
      status: "done",
      response: response({
        headers: [
          { key: "content-type", value: "application/json" },
          { key: "set-cookie", value: "a=1" },
          { key: "set-cookie", value: "b=2" },
        ],
      }),
    });
    await userEvent.click(screen.getByRole("tab", { name: /Headers/ }));
    expect(screen.queryByRole("button", { name: "Save to file" })).toBeNull();
    const copy = screen.getByRole("button", { name: "Copy" });
    await userEvent.hover(copy);
    expect((await screen.findByRole("tooltip")).textContent).toBe("Copy headers");
    await userEvent.click(copy);
    expect(writeText).toHaveBeenCalledWith(
      "content-type: application/json\nset-cookie: a=1\nset-cookie: b=2",
    );

    await userEvent.click(screen.getByRole("tab", { name: "Body" }));
    expect(screen.getByRole("button", { name: "Save to file" })).toBeDefined();
    // The pointer is still on Copy after the click: move away, then back.
    await userEvent.unhover(screen.getByRole("button", { name: /Cop/ }));
    await userEvent.hover(screen.getByRole("button", { name: /Cop/ }));
    await vi.waitFor(() => {
      expect(screen.getByRole("tooltip").textContent).toBe("Copy body");
    });
  });

  it("saves, ignores a cancelled dialog, and shows failures", async () => {
    saveResponseBody.mockResolvedValueOnce(null);
    show({ status: "done", response: response() });
    await userEvent.click(screen.getByRole("button", { name: "Save to file" }));
    expect(saveResponseBody).toHaveBeenCalledWith("t1");
    expect(lastToast()).toBeUndefined();

    saveResponseBody.mockImplementationOnce(() => {
      useTabsStore.setState({ error: { code: "not_found", message: "Send the request again." } });
      return Promise.resolve(null);
    });
    await userEvent.click(screen.getByRole("button", { name: "Save to file" }));
    expect(lastToast()).toMatchObject({
      kind: "error",
      title: "Couldn't save the response",
      detail: "Send the request again.",
    });
    expect(useTabsStore.getState().error).toBeNull();
  });

  it("reveals a saved file", async () => {
    revealSavedResponse.mockResolvedValueOnce(true).mockImplementationOnce(() => {
      useTabsStore.setState({ error: { code: "io", message: "Could not open the folder." } });
      return Promise.resolve(false);
    });
    show({ status: "done", response: response(), savedPath: "/tmp/response.json" });
    const button = screen.getByRole("button", { name: "Show in Folder" });
    await userEvent.hover(button);
    expect((await screen.findByRole("tooltip")).textContent).toBe("/tmp/response.json");
    await userEvent.click(button);
    expect(revealSavedResponse).toHaveBeenCalledWith("t1");
    expect(lastToast()).toBeUndefined();
    await userEvent.click(button);
    expect(lastToast()).toMatchObject({ kind: "error", detail: "Could not open the folder." });
  });

  it("shows sending (actions disabled), cancelled, and error states", () => {
    show({ status: "sending", executionId: "e2", response: response(), savedPath: "/x" });
    expect(screen.getByText("Sending…")).toBeDefined();
    expect(screen.getByTestId("response-status")).toBeDefined();
    for (const name of ["Copy", "Save to file", "Show in Folder"]) {
      expect(screen.getByRole("button", { name })).toHaveProperty("disabled", true);
    }
    cleanup();

    show({ status: "cancelled", response: response() });
    expect(screen.getByText("Request cancelled")).toBeDefined();
    cleanup();

    show({ status: "error", error: { code: "network", message: "Could not connect." } });
    expect(screen.getByRole("alert").textContent).toContain("Could not connect.");
    expect(screen.queryByText("Send a request to see the response here.")).toBeNull();
  });

  describe("request error card", () => {
    const send = vi.fn(() => Promise.resolve());

    function showError(kind: string, url: string) {
      useTabsStore.setState({
        tabs: [
          {
            id: "t1",
            requestId: null,
            collectionId: null,
            folderId: null,
            title: "T",
            draft: { ...createEmptyDraft(), url },
            savedDraft: null,
          },
        ],
        send,
      });
      show({
        status: "error",
        error: {
          code: "network",
          message: "The host name could not be resolved.",
          details: { kind },
        },
      });
    }

    afterEach(() => {
      useEnvironmentsStore.setState({ environments: [], groups: [] });
      useTabsStore.setState({ tabs: [] });
    });

    it("reads as banqeer's message with no status code, and retries", async () => {
      showError("dns", "https://nowhere.invalid/x");
      expect(screen.getByText("No response")).toBeDefined();
      expect(screen.queryByTestId("response-status")).toBeNull();
      const card = screen.getByRole("alert");
      expect(card.textContent).toContain("Couldn't find the server");
      expect(card.textContent).toContain("nothing here comes from the server");
      expect(card.textContent).toContain("The host name could not be resolved.");
      expect(screen.queryByRole("button", { name: /settings|timeout/i })).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(send).toHaveBeenCalledWith("t1");
    });

    it("shows the attempted address with variables filled and secrets masked", () => {
      useEnvironmentsStore.setState({
        environments: [
          {
            id: "e1",
            groupId: null,
            name: "Local",
            isActive: true,
            variables: [
              { id: "v1", key: "URL", value: "https://api.test", isSecret: false, enabled: true },
              { id: "v2", key: "TOKEN", value: "s3cr3t", isSecret: true, enabled: true },
            ],
          },
        ],
        groups: [],
      });
      showError("dns", "http://{{URL}}/posts/{{TOKEN}}/{{missing}}");
      expect(screen.getByTestId("attempted-address").textContent).toBe(
        "http://https://api.test/posts/••••••/{{missing}}",
      );
      expect(screen.getByRole("alert").textContent).not.toContain("s3cr3t");
    });

    it("offers settings for timeouts and certificate errors", async () => {
      showError("timeout", "https://x");
      expect(screen.getByRole("alert").textContent).toContain("The request timed out");
      await userEvent.click(screen.getByRole("button", { name: "Change timeout" }));
      expect(useNavigationStore.getState()).toMatchObject({
        mainView: "settings",
        settingsPage: "general",
      });
      cleanup();
      showError("tls", "https://x");
      expect(screen.getByRole("button", { name: "Open settings" })).toBeDefined();
    });
  });

  it("marks a recorded response and hides its save actions", () => {
    const createdAt = new Date(2026, 11, 3, 14, 5).toISOString();
    show({ status: "done", response: response(), fromHistory: createdAt, savedPath: "/x" });
    expect(screen.getByText("From history, Dec 3, 2026, 14:05")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Save to file" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show in Folder" })).toBeNull();
    expect(screen.getByRole("button", { name: "Copy" })).toBeDefined();
  });

  it("marks a recorded failure", () => {
    const createdAt = new Date(2026, 11, 3, 14, 5).toISOString();
    show({
      status: "error",
      error: { code: "io", message: "Could not read the body." },
      fromHistory: createdAt,
    });
    expect(screen.getByText("From history, Dec 3, 2026, 14:05")).toBeDefined();
    expect(screen.getByRole("alert").textContent).toContain("Could not read the body.");
  });

  it("offers collapse and expand for JSON, not for plain text", async () => {
    show({
      status: "done",
      response: response({
        contentType: "application/json",
        body: { kind: "text", text: '{"a":{"b":[1,2]},"c":{"d":1}}', truncated: false },
      }),
    });
    await userEvent.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(bodyText()).toContain("⋯");
    await userEvent.click(screen.getByRole("button", { name: "Expand all" }));
    expect(bodyText()).not.toContain("⋯");
    cleanup();

    show({
      status: "done",
      response: response({
        contentType: "text/plain",
        body: { kind: "text", text: "plain", truncated: false },
      }),
    });
    expect(screen.queryByRole("button", { name: "Collapse all" })).toBeNull();
  });

  it("opens JSON raw when Pretty-print is off in the editor settings", async () => {
    useUiSettingsStore.setState({
      uiSettings: { theme: "system", editor: { ...DEFAULT_EDITOR_SETTINGS, autoPretty: false } },
    });
    show({ status: "done", response: response() });
    expect(screen.getByRole("button", { name: "Raw" }).getAttribute("aria-pressed")).toBe("true");
    expect(bodyText()).toBe('{"ok":true}');
    await userEvent.click(screen.getByRole("button", { name: "Pretty" }));
    expect(bodyText()).toContain('"ok": true');
    useUiSettingsStore.setState({
      uiSettings: { theme: "system", editor: DEFAULT_EDITOR_SETTINGS },
    });
  });

  it("colors status codes by class", () => {
    expect(statusColor(204)).toContain("emerald");
    expect(statusColor(301)).toContain("sky");
    expect(statusColor(404)).toContain("amber");
    expect(statusColor(503)).toContain("red");
    expect(statusColor(101)).toContain("muted");
  });
});
