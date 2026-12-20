import { Briefcase, Check, ChevronDown, Plus, Settings2 } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";

import { useNavigationStore } from "@/app/navigation";
import { cn } from "@/lib/utils";

import { WorkspaceNameDialog } from "./name-dialog";
import { useActiveWorkspace, useWorkspacesStore } from "./store";

const ITEM =
  "flex h-7 cursor-default items-center gap-2 rounded-sm px-2 text-xs outline-none select-none data-[highlighted]:bg-accent [&_svg]:size-3.5";

/** The active workspace and a menu to switch, create, or manage (ADR-0021). */
export function WorkspaceSwitcher() {
  const active = useActiveWorkspace();
  const workspaces = useWorkspacesStore((state) => state.workspaces);
  const busy = useWorkspacesStore((state) => state.busy);
  const switchTo = useWorkspacesStore((state) => state.switchTo);
  const create = useWorkspacesStore((state) => state.create);
  const openSettings = useNavigationStore((state) => state.openSettings);
  const [creating, setCreating] = useState(false);

  if (!active) return null;
  return (
    <div className="border-b px-2 py-1.5">
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger
          aria-label={`Workspace: ${active.name}`}
          disabled={busy}
          className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-xs font-medium outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60 data-[state=open]:bg-foreground/5"
        >
          <Briefcase aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-left">{active.name}</span>
          <ChevronDown aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={4}
            className="z-50 max-h-80 min-w-56 overflow-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
          >
            <DropdownMenu.Label className="px-2 py-1 text-[11px] font-semibold text-muted-foreground uppercase">
              Workspaces
            </DropdownMenu.Label>
            {workspaces.map((workspace) => (
              <DropdownMenu.Item
                key={workspace.id}
                className={ITEM}
                onSelect={() => void switchTo(workspace.id)}
              >
                <Check
                  aria-hidden
                  className={cn(workspace.id === active.id ? "opacity-100" : "opacity-0")}
                />
                <span className="truncate">{workspace.name}</span>
              </DropdownMenu.Item>
            ))}
            <DropdownMenu.Separator className="my-1 h-px bg-border" />
            <DropdownMenu.Item
              className={ITEM}
              onSelect={() => {
                setCreating(true);
              }}
            >
              <Plus aria-hidden />
              New workspace…
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className={ITEM}
              onSelect={() => {
                openSettings("workspaces");
              }}
            >
              <Settings2 aria-hidden />
              Manage workspaces…
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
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
    </div>
  );
}
