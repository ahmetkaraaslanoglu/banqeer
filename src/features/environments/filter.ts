import type { StoredEnvironment, StoredEnvironmentGroup } from "@/lib/ipc/schemas/environment";

export type GroupBranch = {
  group: StoredEnvironmentGroup;
  environments: StoredEnvironment[];
};

/** Groups (in order) with their environments, then ungrouped environments. */
export type EnvironmentTree = { groups: GroupBranch[]; ungrouped: StoredEnvironment[] };

function matches(text: string, query: string): boolean {
  return text.toLocaleLowerCase().includes(query);
}

/**
 * Builds the tree, filtered by `query` (case-insensitive, trimmed): a group
 * whose name matches keeps all its environments; otherwise only matching
 * environments are kept, with their group. An empty query keeps everything,
 * empty groups included.
 */
export function buildTree(
  groups: readonly StoredEnvironmentGroup[],
  environments: readonly StoredEnvironment[],
  query = "",
): EnvironmentTree {
  const needle = query.trim().toLocaleLowerCase();
  const byGroup = new Map<string, StoredEnvironment[]>();
  const ungrouped: StoredEnvironment[] = [];
  const known = new Set(groups.map((group) => group.id));
  for (const environment of environments) {
    if (environment.groupId !== null && known.has(environment.groupId)) {
      const list = byGroup.get(environment.groupId) ?? [];
      list.push(environment);
      byGroup.set(environment.groupId, list);
    } else {
      ungrouped.push(environment);
    }
  }

  const branches: GroupBranch[] = [];
  for (const group of groups) {
    const members = byGroup.get(group.id) ?? [];
    if (needle === "" || matches(group.name, needle)) {
      branches.push({ group, environments: members });
      continue;
    }
    const hits = members.filter((environment) => matches(environment.name, needle));
    if (hits.length > 0) branches.push({ group, environments: hits });
  }

  return {
    groups: branches,
    ungrouped: needle === "" ? ungrouped : ungrouped.filter((entry) => matches(entry.name, needle)),
  };
}

/** Whether the tree shows nothing. */
export function isEmptyTree(tree: EnvironmentTree): boolean {
  return tree.groups.length === 0 && tree.ungrouped.length === 0;
}
