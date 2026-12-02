import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  deleteEnvironment,
  listEnvironments,
  saveEnvironment,
  setActiveEnvironment,
} from "./environments";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const stored = { id: "e1", name: "Dev", isActive: false, variables: [] };

describe("environment commands", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("listEnvironments calls environment_list without arguments", async () => {
    invokeMock.mockResolvedValue([stored]);

    await expect(listEnvironments()).resolves.toEqual([stored]);
    expect(invokeMock).toHaveBeenCalledWith("environment_list", undefined);
  });

  it("saveEnvironment passes the environment under `environment`", async () => {
    invokeMock.mockResolvedValue(stored);
    const input = { ...stored, id: null };

    await expect(saveEnvironment(input)).resolves.toEqual(stored);
    expect(invokeMock).toHaveBeenCalledWith("environment_save", { environment: input });
  });

  it("deleteEnvironment passes the id", async () => {
    invokeMock.mockResolvedValue(null);

    await expect(deleteEnvironment("e1")).resolves.toBeUndefined();
    expect(invokeMock).toHaveBeenCalledWith("environment_delete", { id: "e1" });
  });

  it("setActiveEnvironment passes an id or null", async () => {
    invokeMock.mockResolvedValue(null);

    await setActiveEnvironment("e1");
    await setActiveEnvironment(null);
    expect(invokeMock).toHaveBeenNthCalledWith(1, "environment_set_active", { id: "e1" });
    expect(invokeMock).toHaveBeenNthCalledWith(2, "environment_set_active", { id: null });
  });

  it("rejects a saved environment without an id", async () => {
    invokeMock.mockResolvedValue({ ...stored, id: null });

    await expect(saveEnvironment(stored)).rejects.toMatchObject({ code: "internal" });
  });

  it("passes AppErrors through", async () => {
    invokeMock.mockRejectedValue({
      code: "conflict",
      message: "An environment with this name already exists.",
      details: { field: "name" },
    });

    await expect(saveEnvironment(stored)).rejects.toMatchObject({ code: "conflict" });
  });
});
