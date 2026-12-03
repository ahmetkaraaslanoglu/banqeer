import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { IDLE_EXECUTION, useTabsStore, type TabExecution } from "@/features/tabs/store";
import type { HttpResponse } from "@/lib/ipc/schemas/http";

import { ResponseSummary } from "./response-summary";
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
  render(<ResponseSummary tabId="t1" />);
}

describe("ResponseSummary", () => {
  afterEach(() => {
    cleanup();
    useTabsStore.setState({ executions: {} });
  });

  it("invites to send when idle", () => {
    show({});
    expect(screen.getByText("Send a request to see the response here.")).toBeDefined();
  });

  it("shows status, time, size, and the text body", () => {
    show({ status: "done", response: response() });
    expect(screen.getByTestId("response-status").textContent).toBe("200 OK");
    expect(screen.getByText("1.25 s")).toBeDefined();
    expect(screen.getByText("1.5 KB")).toBeDefined();
    expect(screen.getByLabelText("Response body").textContent).toBe('{"ok":true}');
    expect(screen.queryByText("Preview truncated")).toBeNull();
  });

  it("marks truncated previews, binary bodies, warnings", () => {
    show({
      status: "done",
      response: response({
        body: { kind: "text", text: "x", truncated: true },
        unresolvedVariables: ["host", "token"],
        tlsVerificationDisabled: true,
      }),
    });
    expect(screen.getByText("Preview truncated")).toBeDefined();
    expect(screen.getByText("Unresolved variables: host, token")).toBeDefined();
    expect(screen.getByText("TLS verification is off")).toBeDefined();
    cleanup();

    show({ status: "done", response: response({ body: { kind: "binary" } }) });
    expect(screen.getByText("Binary body (1.5 KB), not shown")).toBeDefined();
  });

  it("shows sending, cancelled, and error states", () => {
    show({ status: "sending", executionId: "e2", response: response() });
    expect(screen.getByText("Sending…")).toBeDefined();
    expect(screen.getByTestId("response-status")).toBeDefined();
    cleanup();

    show({ status: "cancelled", response: response() });
    expect(screen.getByText("Request cancelled")).toBeDefined();
    cleanup();

    show({ status: "error", error: { code: "network", message: "Could not connect." } });
    expect(screen.getByRole("alert").textContent).toBe("Could not connect.");
    expect(screen.queryByText("Send a request to see the response here.")).toBeNull();
  });

  it("colors status codes by class", () => {
    expect(statusColor(204)).toContain("emerald");
    expect(statusColor(301)).toContain("sky");
    expect(statusColor(404)).toContain("amber");
    expect(statusColor(503)).toContain("red");
    expect(statusColor(101)).toContain("muted");
  });
});
