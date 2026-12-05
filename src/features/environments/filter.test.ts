import { describe, expect, it } from "vitest";

import type { StoredEnvironment, StoredEnvironmentGroup } from "@/lib/ipc/schemas/environment";

import { buildTree, isEmptyTree } from "./filter";

function group(id: string, name: string): StoredEnvironmentGroup {
  return { id, name, variables: [] };
}

function env(id: string, name: string, groupId: string | null): StoredEnvironment {
  return { id, groupId, name, isActive: false, variables: [] };
}

const groups = [group("g1", "Buca Belediyesi"), group("g2", "ABB"), group("g3", "Empty")];
const environments = [
  env("e1", "Admin", "g1"),
  env("e2", "User 1", "g1"),
  env("e3", "Admin", "g2"),
  env("e4", "Local", null),
  env("e5", "Orphan", "gone"),
];

function names(query: string) {
  const tree = buildTree(groups, environments, query);
  return {
    groups: tree.groups.map((branch) => [
      branch.group.name,
      branch.environments.map((entry) => entry.name),
    ]),
    ungrouped: tree.ungrouped.map((entry) => entry.name),
  };
}

describe("buildTree", () => {
  it("groups environments in order, keeping empty groups and ungrouped last", () => {
    expect(names("")).toEqual({
      groups: [
        ["Buca Belediyesi", ["Admin", "User 1"]],
        ["ABB", ["Admin"]],
        ["Empty", []],
      ],
      ungrouped: ["Local", "Orphan"],
    });
  });

  it("keeps every environment of a matching group", () => {
    expect(names("buca")).toEqual({
      groups: [["Buca Belediyesi", ["Admin", "User 1"]]],
      ungrouped: [],
    });
  });

  it("keeps matching environments with their group, case-insensitively", () => {
    expect(names("  ADMIN ")).toEqual({
      groups: [
        ["Buca Belediyesi", ["Admin"]],
        ["ABB", ["Admin"]],
      ],
      ungrouped: [],
    });
    expect(names("loc").ungrouped).toEqual(["Local"]);
  });

  it("reports an empty result", () => {
    expect(isEmptyTree(buildTree(groups, environments, "zzz"))).toBe(true);
    expect(isEmptyTree(buildTree(groups, environments, ""))).toBe(false);
  });
});
