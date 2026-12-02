import { beforeEach, describe, expect, it, vi } from "vitest";

import { revealSavedFile, saveResponseBody } from "./response";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

describe("response commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("saveResponseBody passes executionId and filePath", async () => {
    const saved = { savedPath: "/tmp/a.json", bytesWritten: 3 };
    invokeMock.mockResolvedValue(saved);
    await expect(saveResponseBody("e1", "/tmp/a.json")).resolves.toEqual(saved);
    expect(invokeMock).toHaveBeenCalledWith("response_save_body", {
      executionId: "e1",
      filePath: "/tmp/a.json",
    });
  });

  it("revealSavedFile passes only the executionId", async () => {
    invokeMock.mockResolvedValue(null);
    await revealSavedFile("e1");
    expect(invokeMock).toHaveBeenCalledWith("response_reveal_saved_file", { executionId: "e1" });
  });

  it("rejects a malformed result", async () => {
    invokeMock.mockResolvedValue({ savedPath: 1, bytesWritten: 3 });
    await expect(saveResponseBody("e1", "/x")).rejects.toMatchObject({ code: "internal" });
  });
});
