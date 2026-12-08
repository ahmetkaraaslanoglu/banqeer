import { beforeEach, describe, expect, it, vi } from "vitest";

import { openAppLink } from "./app";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

describe("app commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("opens a named project page", async () => {
    invokeMock.mockResolvedValueOnce(null);
    await openAppLink("issues");
    expect(invokeMock).toHaveBeenCalledWith("app_open_link", { link: "issues" });
  });

  it("refuses anything but a known page", async () => {
    // @ts-expect-error: only named pages are accepted.
    await expect(openAppLink("https://example.com")).rejects.toThrow();
    expect(invokeMock).not.toHaveBeenCalled();
  });
});
