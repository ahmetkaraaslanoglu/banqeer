import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadTabs, saveTabs } from "./tabs";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const tab = {
  id: "t1",
  requestId: "r1",
  title: "R",
  draft: null,
  position: 0,
  isActive: true,
};

describe("tab commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("loadTabs calls tabs_load", async () => {
    invokeMock.mockResolvedValue([tab]);
    await expect(loadTabs()).resolves.toEqual([tab]);
    expect(invokeMock).toHaveBeenCalledWith("tabs_load", undefined);
  });

  it("saveTabs passes the session as tabs", async () => {
    invokeMock.mockResolvedValue(null);
    await saveTabs([tab]);
    expect(invokeMock).toHaveBeenCalledWith("tabs_save", { tabs: [tab] });
  });

  it("rejects a malformed session", async () => {
    invokeMock.mockResolvedValue([{ ...tab, isActive: "yes" }]);
    await expect(loadTabs()).rejects.toMatchObject({ code: "internal" });
  });
});
