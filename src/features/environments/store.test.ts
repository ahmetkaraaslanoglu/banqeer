import { beforeEach, describe, expect, it, vi } from "vitest";

import { IpcError } from "@/lib/ipc/errors";
import type { StoredEnvironment, StoredEnvironmentGroup } from "@/lib/ipc/schemas/environment";

import {
  selectActiveEnvironment,
  selectActiveEnvironmentId,
  selectActiveGroup,
  useEnvironmentsStore,
} from "./store";

const ipc = vi.hoisted(() => ({
  listEnvironments: vi.fn(),
  saveEnvironment: vi.fn(),
  deleteEnvironment: vi.fn(),
  setActiveEnvironment: vi.fn(),
  listEnvironmentGroups: vi.fn(),
  saveEnvironmentGroup: vi.fn(),
  deleteEnvironmentGroup: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/environments", () => ipc);

const dev: StoredEnvironment = {
  id: "e1",
  groupId: null,
  name: "Dev",
  isActive: true,
  variables: [{ id: "v1", key: "host", value: "localhost", isSecret: false, enabled: true }],
};
const prod: StoredEnvironment = {
  id: "e2",
  groupId: null,
  name: "Prod",
  isActive: false,
  variables: [],
};
const buca: StoredEnvironmentGroup = {
  id: "g1",
  name: "Buca",
  variables: [{ id: "gv1", key: "baseUrl", value: "u", isSecret: false, enabled: true }],
};
const dbError = new IpcError({ code: "database", message: "A database error occurred." });

function state() {
  return useEnvironmentsStore.getState();
}

describe("environments store", () => {
  beforeEach(() => {
    for (const mock of Object.values(ipc)) mock.mockReset();
    useEnvironmentsStore.setState({
      environments: [],
      groups: [],
      status: "idle",
      saving: false,
      error: null,
    });
    ipc.listEnvironmentGroups.mockResolvedValue([]);
  });

  it("load stores the environments and groups", async () => {
    ipc.listEnvironments.mockResolvedValue([dev, prod]);
    ipc.listEnvironmentGroups.mockResolvedValue([buca]);

    await state().load();

    expect(state().status).toBe("ready");
    expect(state().environments).toEqual([dev, prod]);
    expect(state().groups).toEqual([buca]);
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

  it("save moves an environment that changed group to the end", async () => {
    const third = { ...prod, id: "e3", name: "Third" };
    useEnvironmentsStore.setState({ environments: [dev, prod, third] });
    const moved = { ...dev, groupId: "g1" };
    ipc.saveEnvironment.mockResolvedValue(moved);

    await state().save(moved);

    expect(state().environments.map((entry) => entry.id)).toEqual(["e2", "e3", "e1"]);
  });

  it("saveGroup appends or replaces a group", async () => {
    ipc.saveEnvironmentGroup.mockResolvedValueOnce(buca);
    await expect(state().saveGroup({ ...buca, id: null })).resolves.toEqual(buca);
    expect(state().groups).toEqual([buca]);

    const renamed = { ...buca, name: "Buca Belediyesi" };
    ipc.saveEnvironmentGroup.mockResolvedValueOnce(renamed);
    await state().saveGroup(renamed);
    expect(state().groups).toEqual([renamed]);

    ipc.saveEnvironmentGroup.mockRejectedValueOnce(dbError);
    await expect(state().saveGroup(buca)).resolves.toBeNull();
    expect(state().groups).toEqual([renamed]);
    expect(state().error?.code).toBe("database");
  });

  it("removeGroup drops the group and its environments", async () => {
    const grouped = { ...dev, groupId: "g1" };
    useEnvironmentsStore.setState({ environments: [grouped, prod], groups: [buca] });
    ipc.deleteEnvironmentGroup.mockResolvedValue(undefined);

    await expect(state().removeGroup("g1")).resolves.toBe(true);

    expect(state().groups).toEqual([]);
    expect(state().environments).toEqual([prod]);
    expect(ipc.deleteEnvironmentGroup).toHaveBeenCalledWith("g1");
  });

  it("selectActiveGroup returns the active environment's group", () => {
    const base = state();
    const grouped = { ...dev, groupId: "g1" };
    expect(selectActiveGroup({ ...base, environments: [grouped], groups: [buca] })).toEqual(buca);
    expect(selectActiveGroup({ ...base, environments: [dev], groups: [buca] })).toBeNull();
    expect(selectActiveGroup({ ...base, environments: [prod], groups: [buca] })).toBeNull();
  });
});
