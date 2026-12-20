import { Plus } from "lucide-react";
import { useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { WorkspaceNameDialog } from "@/features/workspaces/name-dialog";
import { useWorkspacesStore } from "@/features/workspaces/store";
import type { Workspace } from "@/lib/ipc/schemas/workspace";

import { SettingRow, SettingsCard, SettingsPage } from "../settings-layout";

/** Settings → Workspaces: create, rename, switch, and delete (ADR-0021). */
export function WorkspacesPage() {
  const workspaces = useWorkspacesStore((state) => state.workspaces);
  const activeId = useWorkspacesStore((state) => state.activeId);
  const busy = useWorkspacesStore((state) => state.busy);
  const { create, rename, remove, switchTo } = useWorkspacesStore.getState();
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<Workspace | null>(null);
  const [deleting, setDeleting] = useState<Workspace | null>(null);

  return (
    <SettingsPage
      title="Workspaces"
      description="Separate places on this device, each with its own collections, environments, history, and tabs. Settings are shared."
    >
      <SettingsCard title="Your workspaces">
        {workspaces.map((workspace) => {
          const active = workspace.id === activeId;
          return (
            <SettingRow
              key={workspace.id}
              label={workspace.name}
              description={
                [active ? "Active" : null, workspace.isDefault ? "Default, can't be deleted" : null]
                  .filter(Boolean)
                  .join(" · ") || undefined
              }
              control={
                <div className="flex items-center gap-2">
                  {!active && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void switchTo(workspace.id)}
                    >
                      Switch to
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    aria-label={`Rename ${workspace.name}`}
                    onClick={() => {
                      setRenaming(workspace);
                    }}
                  >
                    Rename…
                  </Button>
                  {!workspace.isDefault && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      aria-label={`Delete ${workspace.name}`}
                      onClick={() => {
                        setDeleting(workspace);
                      }}
                    >
                      Delete…
                    </Button>
                  )}
                </div>
              }
            />
          );
        })}
        <div className="px-4 py-3">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => {
              setCreating(true);
            }}
          >
            <Plus aria-hidden />
            New workspace
          </Button>
        </div>
      </SettingsCard>

      <WorkspaceNameDialog
        open={creating}
        title="New workspace"
        description="A separate place for its own collections, environments, history, and tabs."
        submitLabel="Create"
        onSubmit={create}
        onClose={() => {
          setCreating(false);
        }}
      />
      <WorkspaceNameDialog
        open={renaming !== null}
        title="Rename workspace"
        description="The name is only a label; the workspace's data stays as it is."
        submitLabel="Rename"
        initialName={renaming?.name ?? ""}
        onSubmit={(name) => (renaming ? rename(renaming.id, name) : Promise.resolve(false))}
        onClose={() => {
          setRenaming(null);
        }}
      />
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its collections, environments, history, and tabs are deleted from this device. This
              cannot be undone. Other workspaces are not affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleting) void remove(deleting.id);
              }}
            >
              Delete workspace
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsPage>
  );
}
