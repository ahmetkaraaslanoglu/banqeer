import { useMemo } from "react";

import type { VariableInfo, VariableResolver } from "@/components/editor/variables";
import type { Environment, EnvironmentGroup } from "@/lib/ipc/schemas/environment";

import { selectActiveEnvironment, selectActiveGroup, useEnvironmentsStore } from "./store";

/**
 * Looks up `{{name}}` for highlighting and hover previews only. Rust
 * resolves what is sent (ADR-0007, ADR-0014: the group's variables, then the
 * environment's on top); secret values never leave this module as preview
 * text (ADR-0008).
 */
export type VariableLookup =
  | { status: "noEnvironment" }
  | {
      status: "resolved";
      value: string;
      secret: boolean;
      /** Where the value comes from; `groupName` is set for `"group"`. */
      source: "environment" | "group";
      groupName: string | null;
    }
  | { status: "unresolved"; environmentName: string };

export const SECRET_MASK = "••••••";

export function lookupVariable(
  name: string,
  environment: Environment | null,
  group: EnvironmentGroup | null = null,
): VariableLookup {
  if (!environment) return { status: "noEnvironment" };
  // Keys are unique per environment and per group, so the first match is the one.
  const own = environment.variables.find((entry) => entry.enabled && entry.key === name);
  if (own) {
    return {
      status: "resolved",
      value: own.value,
      secret: own.isSecret,
      source: "environment",
      groupName: null,
    };
  }
  const inherited = group?.variables.find((entry) => entry.enabled && entry.key === name);
  if (group && inherited) {
    return {
      status: "resolved",
      value: inherited.value,
      secret: inherited.isSecret,
      source: "group",
      groupName: group.name,
    };
  }
  return { status: "unresolved", environmentName: environment.name };
}

/** The hover text for a lookup; a secret shows as `••••••`. */
export function previewText(lookup: VariableLookup): string {
  switch (lookup.status) {
    case "noEnvironment":
      return "No active environment";
    case "unresolved":
      return `Not defined in ${lookup.environmentName}`;
    case "resolved":
      return lookup.secret ? SECRET_MASK : lookup.value;
  }
}

/** "from <group>" for an inherited value, else `null`. */
export function sourceText(lookup: VariableLookup): string | null {
  return lookup.status === "resolved" && lookup.source === "group"
    ? `from ${lookup.groupName ?? ""}`
    : null;
}

export function describeVariable(
  name: string,
  environment: Environment | null,
  group: EnvironmentGroup | null = null,
): VariableInfo {
  const lookup = lookupVariable(name, environment, group);
  return { status: lookup.status, preview: previewText(lookup), source: sourceText(lookup) };
}

/** The active environment, or `null`. */
export function useActiveEnvironment() {
  return useEnvironmentsStore(selectActiveEnvironment);
}

/** A resolver for the active environment and its group; new only when they change. */
export function useVariableResolver(): VariableResolver {
  const environment = useActiveEnvironment();
  const group = useEnvironmentsStore(selectActiveGroup);
  return useMemo(
    () => (name: string) => describeVariable(name, environment, group),
    [environment, group],
  );
}
