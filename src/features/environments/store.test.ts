import { beforeEach, describe, expect, it, vi } from "vitest";

import { IpcError } from "@/lib/ipc/errors";
import type { StoredEnvironment } from "@/lib/ipc/schemas/environment";

import { selectActiveEnvironment, selectActiveEnvironmentId, useEnvironmentsStore } from "./store";

const ipc = vi.hoisted(() => ({
  listEnvironments: vi.fn(),
  saveEnvironment: vi.fn(),
  deleteEnvironment: vi.fn(),
  setActiveEnvironment: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/environments", () => ipc);

const dev: StoredEnvironment = {
  id: "e1",
  name: "Dev",
  isActive: true,
  variables: [{ id: "v1", key: "host", value: "localhost", isSecret: false, enabled: true }],
};
const prod: StoredEnvironment = { id: "e2", name: "Prod", isActive: false, variables: [] };
const dbError = new IpcError({ code: "database", message: "A database error occurred." });

function state() {
  return useEnvironmentsStore.getState();
}

describe("environments store", () => {
  beforeEach(() => {
    for (const mock of Object.values(ipc)) mock.mockReset();
    useEnvironmentsStore.setState({ environments: [], status: "idle", saving: false, error: null });
  });

  it("load stores the list", async () => {
    ipc.listEnvironments.mockResolvedValue([dev, prod]);

    await state().load();

    expect(state().status).toBe("ready");
    expect(state().environments).toEqual([dev, prod]);
  });

  it("load records the error", async () => {
    ipc.listEnvironments.mockRejectedValue(dbError);

    await state().load();

    expect(state().status).toBe("error");
    expect(state().error?.code).toBe("database");
  });

  it("save appends a new environment", async () => {
    useEnvironmentsStore.setState({ environments: [dev], status: "ready" });
    ipc.saveEnvironment.mockResolvedValue(prod);
    const input = { ...prod, id: null };

    await expect(state().save(input)).resolves.toEqual(prod);

    expect(ipc.saveEnvironment).toHaveBeenCalledWith(input);
    expect(state().environments).toEqual([dev, prod]);
    expect(state().saving).toBe(false);
  });

  it("save replaces an existing environment in place", async () => {
    useEnvironmentsStore.setState({ environments: [dev, prod], status: "ready" });
    const renamed = { ...dev, name: "Development" };
    ipc.saveEnvironment.mockResolvedValue(renamed);

    await state().save(renamed);

    expect(state().environments).toEqual([renamed, prod]);
  });

  it("save keeps the list and returns null on failure", async () => {
    useEnvironmentsStore.setState({ environments: [dev], status: "ready" });
    ipc.saveEnvironment.mockRejectedValue(
      new IpcError({ code: "conflict", message: "Duplicate.", details: { field: "name" } }),
    );

    await expect(state().save({ ...prod, id: null })).resolves.toBeNull();

    expect(state().environments).toEqual([dev]);
    expect(state().error).toMatchObject({ code: "conflict", details: { field: "name" } });
    expect(state().saving).toBe(false);
  });

  it("remove deletes the entry", async () => {
    useEnvironmentsStore.setState({ environments: [dev, prod], status: "ready" });
    ipc.deleteEnvironment.mockResolvedValue(undefined);

    await expect(state().remove("e1")).resolves.toBe(true);

    expect(ipc.deleteEnvironment).toHaveBeenCalledWith("e1");
    expect(state().environments).toEqual([prod]);
  });

  it("remove keeps the list on failure", async () => {
    useEnvironmentsStore.setState({ environments: [dev, prod], status: "ready" });
    ipc.deleteEnvironment.mockRejectedValue(dbError);

    await expect(state().remove("e1")).resolves.toBe(false);

    expect(state().environments).toEqual([dev, prod]);
    expect(state().error?.code).toBe("database");
  });

  it("setActive marks exactly one environment, or none with null", async () => {
    useEnvironmentsStore.setState({ environments: [dev, prod], status: "ready" });
    ipc.setActiveEnvironment.mockResolvedValue(undefined);

    await expect(state().setActive("e2")).resolves.toBe(true);
    expect(state().environments.map((entry) => entry.isActive)).toEqual([false, true]);

    await state().setActive(null);
    expect(ipc.setActiveEnvironment).toHaveBeenLastCalledWith(null);
    expect(state().environments.map((entry) => entry.isActive)).toEqual([false, false]);
  });

  it("setActive keeps the flags on failure", async () => {
    useEnvironmentsStore.setState({ environments: [dev, prod], status: "ready" });
    ipc.setActiveEnvironment.mockRejectedValue(
      new IpcError({ code: "not_found", message: "Missing." }),
    );

    await expect(state().setActive("e2")).resolves.toBe(false);

    expect(state().environments.map((entry) => entry.isActive)).toEqual([true, false]);
    expect(state().error?.code).toBe("not_found");
  });

  it("maps unexpected errors to internal", async () => {
    ipc.listEnvironments.mockRejectedValue(new Error("boom"));

    await state().load();

    expect(state().error?.code).toBe("internal");
  });

  it("selectors return the active environment and its id", () => {
    const base = state();
    expect(selectActiveEnvironment({ ...base, environments: [dev, prod] })).toEqual(dev);
    expect(selectActiveEnvironmentId({ ...base, environments: [dev, prod] })).toBe("e1");
    expect(selectActiveEnvironment({ ...base, environments: [prod] })).toBeNull();
    expect(selectActiveEnvironmentId({ ...base, environments: [] })).toBeNull();
  });

  it("clearError forgets the last error", () => {
    useEnvironmentsStore.setState({ error: { code: "conflict", message: "Taken." } });
    state().clearError();
    expect(state().error).toBeNull();
  });
});
