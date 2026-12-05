import { Folder, Globe, Plus, Search, type LucideIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useMemo, useState } from "react";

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
import { Hint } from "@/components/ui/hint";
import { buttonVariants } from "@/components/ui/button";
import type { StoredEnvironment, StoredEnvironmentGroup } from "@/lib/ipc/schemas/environment";

import { EnvironmentEditor, type EditorTarget } from "./environment-editor";
import { EnvironmentTree, type TreeActions } from "./environment-tree";
import { buildTree, isEmptyTree } from "./filter";
import { MoveEnvironmentDialog } from "./move-environment-dialog";
import { firstFreeName } from "./names";
import { useEnvironmentsStore } from "./store";

type Deleting =
  | { kind: "environment"; environment: StoredEnvironment }
  | { kind: "group"; group: StoredEnvironmentGroup; count: number };

/** The Environments section of the sidebar: groups and environments. */
export function EnvironmentList() {
  const environments = useEnvironmentsStore((state) => state.environments);
  const groups = useEnvironmentsStore((state) => state.groups);
  const error = useEnvironmentsStore((state) => state.error);
  const save = useEnvironmentsStore((state) => state.save);
  const saveGroup = useEnvironmentsStore((state) => state.saveGroup);
  const remove = useEnvironmentsStore((state) => state.remove);
  const removeGroup = useEnvironmentsStore((state) => state.removeGroup);
  const setActive = useEnvironmentsStore((state) => state.setActive);

  const [query, setQuery] = useState("");
  // Expanded group ids, in memory only.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<{ kind: EditorTarget["kind"]; id: string } | null>(null);
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);

  const tree = useMemo(() => buildTree(groups, environments, query), [groups, environments, query]);
  const filtering = query.trim() !== "";
  const empty = groups.length === 0 && environments.length === 0;

  // Looked up on every render, so the editor follows store updates and
  // closes when its item is deleted.
  const editTarget: EditorTarget | null = (() => {
    if (!editing) return null;
    if (editing.kind === "group") {
      const group = groups.find((entry) => entry.id === editing.id);
      return group ? { kind: "group", group } : null;
    }
    const environment = environments.find((entry) => entry.id === editing.id);
    return environment ? { kind: "environment", environment } : null;
  })();
  const moving = environments.find((entry) => entry.id === movingId) ?? null;

  const expand = (groupId: string) => {
    setExpanded((current) => new Set(current).add(groupId));
  };

  const namesIn = (groupId: string | null) =>
    environments.filter((entry) => entry.groupId === groupId).map((entry) => entry.name);

  const createEnvironment = async (groupId: string | null) => {
    const stored = await save({
      id: null,
      groupId,
      name: firstFreeName("New environment", namesIn(groupId)),
      isActive: false,
      variables: [],
    });
    if (!stored) return;
    if (groupId !== null) expand(groupId);
    setEditing({ kind: "environment", id: stored.id });
  };

  const createGroup = async () => {
    const stored = await saveGroup({
      id: null,
      name: firstFreeName(
        "New group",
        groups.map((group) => group.name),
      ),
      variables: [],
    });
    if (stored) setEditing({ kind: "group", id: stored.id });
  };

  const actions: TreeActions = {
    edit: (environment) => {
      setEditing({ kind: "environment", id: environment.id });
    },
    editGroup: (group) => {
      setEditing({ kind: "group", id: group.id });
    },
    setActive: (id) => void setActive(id),
    duplicate: (environment) =>
      void save({
        id: null,
        groupId: environment.groupId,
        name: firstFreeName(`${environment.name} Copy`, namesIn(environment.groupId)),
        isActive: false,
        variables: environment.variables.map((variable) => ({ ...variable, id: null })),
      }),
    move: (environment) => {
      setMovingId(environment.id);
    },
    remove: (environment) => {
      setDeleting({ kind: "environment", environment });
    },
    removeGroup: (group) => {
      setDeleting({
        kind: "group",
        group,
        count: environments.filter((entry) => entry.groupId === group.id).length,
      });
    },
    newInGroup: (group) => void createEnvironment(group.id),
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between px-3 pt-3">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Environments
        </h2>
        <AddMenu
          onEnvironment={() => void createEnvironment(null)}
          onGroup={() => void createGroup()}
        />
      </div>
      {error && (
        <p role="alert" className="mx-3 mt-2 text-xs text-destructive">
          {error.message}
        </p>
      )}
      {empty ? (
        <div className="flex flex-col items-start gap-2 px-3 py-2">
          <p className="text-xs text-muted-foreground">No environments yet.</p>
          <div className="flex w-full flex-col gap-1.5">
            <EmptyButton icon={Globe} onClick={() => void createEnvironment(null)}>
              New environment
            </EmptyButton>
            <EmptyButton icon={Folder} onClick={() => void createGroup()}>
              New group
            </EmptyButton>
          </div>
          <p className="text-[11px] leading-snug text-muted-foreground/80">
            A group shares its variables with the environments inside it.
          </p>
        </div>
      ) : (
        <>
          <div className="mx-3 mt-2 flex h-7 items-center gap-1.5 rounded-md border bg-muted/40 px-2 focus-within:border-ring focus-within:bg-background">
            <Search aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              aria-label="Filter environments"
              placeholder="Filter"
              value={query}
              spellCheck={false}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") setQuery("");
              }}
              className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground/70"
            />
          </div>
          {isEmptyTree(tree) ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">No matches.</p>
          ) : (
            <EnvironmentTree
              tree={tree}
              expanded={expanded}
              forceExpanded={filtering}
              onToggle={(groupId) => {
                setExpanded((current) => {
                  const next = new Set(current);
                  if (!next.delete(groupId)) next.add(groupId);
                  return next;
                });
              }}
              actions={actions}
            />
          )}
        </>
      )}

      <EnvironmentEditor
        target={editTarget}
        onClose={() => {
          setEditing(null);
        }}
      />
      <MoveEnvironmentDialog
        environment={moving}
        onClose={() => {
          setMovingId(null);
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
            <AlertDialogTitle>
              Delete {deleting?.kind === "group" ? deleting.group.name : deleting?.environment.name}
              ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleting?.kind === "group"
                ? `Its ${String(deleting.count)} ${deleting.count === 1 ? "environment" : "environments"} and their variables are deleted too. This cannot be undone.`
                : "Its variables are deleted too. This cannot be undone."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "destructive" })}
              onClick={() => {
                if (deleting?.kind === "group") void removeGroup(deleting.group.id);
                else if (deleting) void remove(deleting.environment.id);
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

function AddMenu({ onEnvironment, onGroup }: { onEnvironment: () => void; onGroup: () => void }) {
  const item =
    "flex h-7 cursor-default items-center rounded-sm px-2 text-xs outline-none select-none data-[highlighted]:bg-accent";
  return (
    <DropdownMenu.Root modal={false}>
      {/* The menu trigger outside, so its `data-state` (open) wins over the tooltip's. */}
      <DropdownMenu.Trigger asChild>
        <Hint content="New environment or group">
          <button
            type="button"
            aria-label="Add"
            className="flex size-5 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-foreground/10"
          >
            <Plus aria-hidden className="size-3.5" />
          </button>
        </Hint>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-40 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
          onCloseAutoFocus={(event) => {
            // Keep focus in the editor that the action opens.
            event.preventDefault();
          }}
        >
          <DropdownMenu.Item onSelect={onEnvironment} className={item}>
            New environment
          </DropdownMenu.Item>
          <DropdownMenu.Item onSelect={onGroup} className={item}>
            New group
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

type EmptyButtonProps = { icon: LucideIcon; onClick: () => void; children: string };

function EmptyButton({ icon: Icon, onClick, children }: EmptyButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-7 w-full items-center gap-2 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      {children}
      <Plus aria-hidden className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
    </button>
  );
}
