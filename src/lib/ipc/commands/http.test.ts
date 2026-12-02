import { beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyDraft } from "../schemas/request";
import { cancelRequest, executeRequest, newExecutionId } from "./http";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const response = {
  executionId: "e1",
  status: 500,
  statusText: "Internal Server Error",
  headers: [],
  contentType: null,
  body: { kind: "binary" },
  sizeBytes: 0,
  durationMs: 1,
  unresolvedVariables: [],
  tlsVerificationDisabled: false,
  historyEntryId: null,
};

describe("http commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("executeRequest passes the four contract arguments", async () => {
    invokeMock.mockResolvedValue(response);
    const args = {
      executionId: "e1",
      request: createEmptyDraft(),
      environmentId: null,
      requestId: "r1",
    };

    await expect(executeRequest(args)).resolves.toEqual(response);
    expect(invokeMock).toHaveBeenCalledWith("http_execute", args);
  });

  it("executeRequest surfaces cancellation and network errors", async () => {
    invokeMock.mockRejectedValueOnce({ code: "cancelled", message: "Cancelled." });
    const args = {
      executionId: "e1",
      request: createEmptyDraft(),
      environmentId: null,
      requestId: null,
    };
    await expect(executeRequest(args)).rejects.toMatchObject({ code: "cancelled" });

    invokeMock.mockRejectedValueOnce({
      code: "network",
      message: "The request timed out.",
      details: { kind: "timeout" },
    });
    await expect(executeRequest(args)).rejects.toMatchObject({
      code: "network",
      appError: { details: { kind: "timeout" } },
    });
  });

  it("cancelRequest passes the execution id", async () => {
    invokeMock.mockResolvedValue(null);

    await expect(cancelRequest("e1")).resolves.toBeUndefined();
    expect(invokeMock).toHaveBeenCalledWith("http_cancel", { executionId: "e1" });
  });

  it("newExecutionId returns distinct UUIDs", () => {
    const first = newExecutionId();
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(newExecutionId()).not.toBe(first);
  });
});
