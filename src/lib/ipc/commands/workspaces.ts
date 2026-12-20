import { invokeCommand } from "../client";
import { WorkspaceListSchema, type WorkspaceList } from "../schemas/workspace";

/** `workspace_list`: every workspace and the active one. */
export function listWorkspaces(): Promise<WorkspaceList> {
  return invokeCommand("workspace_list", undefined, WorkspaceListSchema);
}

/** `workspace_create`: a new, empty workspace, made active. */
export function createWorkspace(name: string): Promise<WorkspaceList> {
  return invokeCommand("workspace_create", { name }, WorkspaceListSchema);
}

/** `workspace_rename`: rename a workspace. */
export function renameWorkspace(id: string, name: string): Promise<WorkspaceList> {
  return invokeCommand("workspace_rename", { id, name }, WorkspaceListSchema);
}

/** `workspace_delete`: delete a workspace and its data (not Default). */
export function deleteWorkspace(id: string): Promise<WorkspaceList> {
  return invokeCommand("workspace_delete", { id }, WorkspaceListSchema);
}

/** `workspace_switch`: make another workspace active. */
export function switchWorkspace(id: string): Promise<WorkspaceList> {
  return invokeCommand("workspace_switch", { id }, WorkspaceListSchema);
}
