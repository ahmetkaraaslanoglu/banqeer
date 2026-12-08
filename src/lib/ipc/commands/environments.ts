import { z } from "zod";

import { invokeCommand } from "../client";
import {
  EnvironmentGroupListSchema,
  EnvironmentListSchema,
  StoredEnvironmentGroupSchema,
  StoredEnvironmentSchema,
  type Environment,
  type EnvironmentGroup,
  type StoredEnvironment,
  type StoredEnvironmentGroup,
} from "../schemas/environment";

/** `environment_list`: every environment with its variables, in display order. */
export function listEnvironments(): Promise<StoredEnvironment[]> {
  return invokeCommand("environment_list", undefined, EnvironmentListSchema);
}

/**
 * `environment_save`: create (`id: null`) or update an environment and replace
 * its variables. `isActive` is ignored. Returns the stored environment.
 */
export function saveEnvironment(environment: Environment): Promise<StoredEnvironment> {
  return invokeCommand("environment_save", { environment }, StoredEnvironmentSchema);
}

/** `environment_delete`: delete an environment and its variables. */
export async function deleteEnvironment(id: string): Promise<void> {
  await invokeCommand("environment_delete", { id }, z.null());
}

/** `environment_set_active`: activate `id`, or clear the active environment with `null`. */
export async function setActiveEnvironment(id: string | null): Promise<void> {
  await invokeCommand("environment_set_active", { id }, z.null());
}

/** `environment_group_list`: every group with its variables, in display order. */
export function listEnvironmentGroups(): Promise<StoredEnvironmentGroup[]> {
  return invokeCommand("environment_group_list", undefined, EnvironmentGroupListSchema);
}

/** `environment_group_save`: create (`id: null`) or update a group and replace its variables. */
export function saveEnvironmentGroup(group: EnvironmentGroup): Promise<StoredEnvironmentGroup> {
  return invokeCommand("environment_group_save", { group }, StoredEnvironmentGroupSchema);
}

/** `environment_group_delete`: delete a group, its environments, and their variables. */
export async function deleteEnvironmentGroup(id: string): Promise<void> {
  await invokeCommand("environment_group_delete", { id }, z.null());
}
