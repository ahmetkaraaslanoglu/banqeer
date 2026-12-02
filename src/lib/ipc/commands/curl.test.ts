import { beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyDraft } from "../schemas/request";
import { exportCurl, importCurl } from "./curl";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

describe("curl commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("importCurl passes the command", async () => {
    const result = { draft: createEmptyDraft(), warnings: [] };
    invokeMock.mockResolvedValue(result);
    await expect(importCurl("curl https://x")).resolves.toEqual(result);
    expect(invokeMock).toHaveBeenCalledWith("curl_import", { command: "curl https://x" });
  });

  it("exportCurl passes request, environmentId and resolveVariables", async () => {
    invokeMock.mockResolvedValue("curl 'https://x'");
    const args = { request: createEmptyDraft(), environmentId: "e1", resolveVariables: true };
    await expect(exportCurl(args)).resolves.toBe("curl 'https://x'");
    expect(invokeMock).toHaveBeenCalledWith("curl_export", args);
  });

  it("rejects a malformed result", async () => {
    invokeMock.mockResolvedValue(42);
    await expect(
      exportCurl({ request: createEmptyDraft(), environmentId: null, resolveVariables: false }),
    ).rejects.toMatchObject({ code: "internal" });
  });
});
