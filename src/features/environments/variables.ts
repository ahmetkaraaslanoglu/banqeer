import { useMemo } from "react";

import type { VariableInfo, VariableResolver } from "@/components/editor/variables";
import type { Environment } from "@/lib/ipc/schemas/environment";

import { selectActiveEnvironment, useEnvironmentsStore } from "./store";

/**
 * Looks up `{{name}}` for highlighting and hover previews only. Rust
 * resolves what is sent (ADR-0007); secret values never leave this module
 * as preview text (ADR-0008).
 */
export type VariableLookup =
  | { status: "noEnvironment" }
  | { status: "resolved"; value: string; secret: boolean }
  | { status: "unresolved"; environmentName: string };

export const SECRET_MASK = "••••••";

export function lookupVariable(name: string, environment: Environment | null): VariableLookup {
  if (!environment) return { status: "noEnvironment" };
  // Keys are unique per environment (ADR-0007), so the first match is the one.
  const variable = environment.variables.find((entry) => entry.enabled && entry.key === name);
  if (!variable) return { status: "unresolved", environmentName: environment.name };
  return { status: "resolved", value: variable.value, secret: variable.isSecret };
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

export function describeVariable(name: string, environment: Environment | null): VariableInfo {
  const lookup = lookupVariable(name, environment);
  return { status: lookup.status, preview: previewText(lookup) };
}

/** The active environment, or `null`. */
export function useActiveEnvironment() {
  return useEnvironmentsStore(selectActiveEnvironment);
}

/** A resolver for the active environment; a new one only when it changes. */
export function useVariableResolver(): VariableResolver {
  const environment = useActiveEnvironment();
  return useMemo(() => (name: string) => describeVariable(name, environment), [environment]);
}
