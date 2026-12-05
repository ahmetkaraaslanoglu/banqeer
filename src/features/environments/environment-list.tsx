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
import { buttonVariants } from "@/components/ui/button";
import { RowContextMenu, RowMenuButton, type MenuEntry } from "@/features/collections/item-menu";
import type { StoredEnvironment } from "@/lib/ipc/schemas/environment";
import { cn } from "@/lib/utils";

import { EnvironmentEditor } from "./environment-editor";
import { firstFreeName } from "./names";
import { useEnvironmentsStore } from "./store";

/** The Environments section of the sidebar. */
export function EnvironmentList() {
  const environments = useEnvironmentsStore((state) => state.environments);
  const error = useEnvironmentsStore((state) => state.error);
  const save = useEnvironmentsStore((state) => state.save);
  const remove = useEnvironmentsStore((state) => state.remove);
  const setActive = useEnvironmentsStore((state) => state.setActive);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<StoredEnvironment | null>(null);
  const editing = environments.find((entry) => entry.id === editingId) ?? null;
  const names = environments.map((entry) => entry.name);

  const create = async () => {
    const stored = await save({
      id: null,
      name: firstFreeName("New environment", names),
      isActive: false,
      variables: [],
    });
    if (stored) setEditingId(stored.id);
  };

  const duplicate = (environment: StoredEnvironment) =>
    void save({
      id: null,
      name: firstFreeName(`${environment.name} Copy`, names),
      isActive: false,
      variables: environment.variables.map((variable) => ({ ...variable, id: null })),
    });

  const entries = (environment: StoredEnvironment): MenuEntry[] => [
    {
      label: "Edit",
      onSelect: () => {
        setEditingId(environment.id);
      },
    },
    environment.isActive
      ? { label: "Deactivate", onSelect: () => void setActive(null) }
      : { label: "Set active", onSelect: () => void setActive(environment.id) },
    {
      label: "Duplicate",
      onSelect: () => {
        duplicate(environment);
      },
    },
    {
      label: "Delete",
      destructive: true,
      onSelect: () => {
        setDeleting(environment);
      },
    },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between px-3 pt-3">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Environments
        </h2>
        <button
          type="button"
          aria-label="New environment"
          title="New environment"
          onClick={() => void create()}
          className="flex size-5 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <Plus aria-hidden className="size-3.5" />
        </button>
      </div>
      {error && (
        <p role="alert" className="mx-3 mt-2 text-xs text-destructive">
          {error.message}
        </p>
      )}
      {environments.length === 0 ? (
        <div className="flex flex-col items-start gap-2 px-3 py-2">
          <p className="text-xs text-muted-foreground">No environments yet.</p>
          <button
            type="button"
            onClick={() => void create()}
            className="flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <Plus aria-hidden className="size-3.5" />
            New environment
          </button>
        </div>
      ) : (
        <div
          role="list"
          aria-label="Environments"
          className="mt-1 min-h-0 flex-1 overflow-auto px-1.5 pb-2"
        >
          {environments.map((environment) => (
            <RowContextMenu key={environment.id} entries={entries(environment)}>
              <div
                role="listitem"
                className="group flex h-7 items-center gap-1.5 rounded-md pr-1 text-xs hover:bg-foreground/5"
              >
                <button
                  type="button"
                  aria-label={environment.name}
                  onClick={() => {
                    setEditingId(environment.id);
                  }}
                  className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pl-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <span
                    role={environment.isActive ? "img" : undefined}
                    aria-label={environment.isActive ? "Active" : undefined}
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      environment.isActive ? "bg-emerald-500" : "bg-transparent",
                    )}
                  />
                  <span className="min-w-0 flex-1 truncate" title={environment.name}>
                    {environment.name}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                    {environment.variables.length}
                  </span>
                </button>
                <RowMenuButton
                  label={`${environment.name} actions`}
                  entries={entries(environment)}
                />
              </div>
            </RowContextMenu>
          ))}
        </div>
      )}

      <EnvironmentEditor
        environment={editing}
        onClose={() => {
          setEditingId(null);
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
              Its variables are deleted too. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "destructive" })}
              onClick={() => {
                if (deleting) void remove(deleting.id);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
