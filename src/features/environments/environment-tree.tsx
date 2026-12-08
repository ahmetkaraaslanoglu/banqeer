import { ChevronRight, Folder } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";

import { Hint } from "@/components/ui/hint";
import { RowContextMenu, RowMenuButton, type MenuEntry } from "@/features/collections/item-menu";
import type { StoredEnvironment, StoredEnvironmentGroup } from "@/lib/ipc/schemas/environment";
import { cn } from "@/lib/utils";

import type { EnvironmentTree as Tree } from "./filter";

export type TreeActions = {
  edit: (environment: StoredEnvironment) => void;
  editGroup: (group: StoredEnvironmentGroup) => void;
  setActive: (id: string | null) => void;
  duplicate: (environment: StoredEnvironment) => void;
  move: (environment: StoredEnvironment) => void;
  remove: (environment: StoredEnvironment) => void;
  removeGroup: (group: StoredEnvironmentGroup) => void;
  newInGroup: (group: StoredEnvironmentGroup) => void;
};

type EnvironmentTreeProps = {
  tree: Tree;
  /** Expanded group ids; every group is shown expanded when `forceExpanded`. */
  expanded: ReadonlySet<string>;
  forceExpanded: boolean;
  onToggle: (groupId: string) => void;
  actions: TreeActions;
};

/** Groups with their environments, then ungrouped environments (`role="tree"`). */
export function EnvironmentTree({
  tree,
  expanded,
  forceExpanded,
  onToggle,
  actions,
}: EnvironmentTreeProps) {
  return (
    <div
      role="tree"
      aria-label="Environments"
      className="mt-2.5 min-h-0 flex-1 overflow-auto px-1.5 pb-2"
    >
      {tree.groups.map(({ group, environments }) => {
        const open = forceExpanded || expanded.has(group.id);
        const entries: MenuEntry[] = [
          {
            label: "New environment",
            onSelect: () => {
              actions.newInGroup(group);
            },
          },
          {
            label: "Edit group",
            onSelect: () => {
              actions.editGroup(group);
            },
          },
          {
            label: "Delete",
            destructive: true,
            onSelect: () => {
              actions.removeGroup(group);
            },
          },
        ];
        return (
          <div role="none" key={group.id}>
            <Row
              label={group.name}
              level={1}
              expanded={open}
              entries={entries}
              onActivate={() => {
                onToggle(group.id);
              }}
              trailing={environments.length}
            >
              <ChevronRight
                aria-hidden
                className={cn(
                  "size-3 shrink-0 text-muted-foreground transition-transform",
                  open && "rotate-90",
                )}
              />
              <Folder aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            </Row>
            {open && (
              <div role="group">
                {environments.map((environment) => (
                  <EnvironmentRow
                    key={environment.id}
                    environment={environment}
                    level={2}
                    actions={actions}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}
      {tree.ungrouped.map((environment) => (
        <EnvironmentRow
          key={environment.id}
          environment={environment}
          level={1}
          actions={actions}
        />
      ))}
    </div>
  );
}

function EnvironmentRow({
  environment,
  level,
  actions,
}: {
  environment: StoredEnvironment;
  level: number;
  actions: TreeActions;
}) {
  const entries: MenuEntry[] = [
    {
      label: "Edit",
      onSelect: () => {
        actions.edit(environment);
      },
    },
    environment.isActive
      ? {
          label: "Deactivate",
          onSelect: () => {
            actions.setActive(null);
          },
        }
      : {
          label: "Set active",
          onSelect: () => {
            actions.setActive(environment.id);
          },
        },
    {
      label: "Duplicate",
      onSelect: () => {
        actions.duplicate(environment);
      },
    },
    {
      label: "Move to…",
      onSelect: () => {
        actions.move(environment);
      },
    },
    {
      label: "Delete",
      destructive: true,
      onSelect: () => {
        actions.remove(environment);
      },
    },
  ];
  return (
    <Row
      label={environment.name}
      level={level}
      expanded={undefined}
      selected={environment.isActive}
      entries={entries}
      onActivate={() => {
        actions.edit(environment);
      }}
      trailing={environment.variables.length}
    >
      {level === 1 && <span className="size-3 shrink-0" />}
      <span
        role={environment.isActive ? "img" : undefined}
        aria-label={environment.isActive ? "Active" : undefined}
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          environment.isActive ? "bg-emerald-500" : "bg-transparent",
        )}
      />
    </Row>
  );
}

type RowProps = {
  label: string;
  level: number;
  expanded: boolean | undefined;
  selected?: boolean;
  entries: MenuEntry[];
  onActivate: () => void;
  trailing: number;
  children: ReactNode;
};

function Row({
  label,
  level,
  expanded,
  selected = false,
  entries,
  onActivate,
  trailing,
  children,
}: RowProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onActivate();
    }
  };
  return (
    <RowContextMenu entries={entries}>
      <div
        role="treeitem"
        tabIndex={0}
        aria-level={level}
        aria-expanded={expanded}
        aria-selected={selected}
        aria-label={label}
        onClick={(event) => {
          // Clicks in the row's menu bubble here through the React portal;
          // only clicks on the row itself activate it.
          if (event.currentTarget.contains(event.target as Node)) onActivate();
        }}
        onKeyDown={onKeyDown}
        style={{ paddingLeft: `${String((level - 1) * 12 + 4)}px` }}
        className="group flex h-7 cursor-default items-center gap-1.5 rounded-md pr-1 text-xs outline-none select-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {children}
        <Hint content={label} whenTruncated delay={400}>
          <span className="min-w-0 flex-1 truncate">{label}</span>
        </Hint>
        <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{trailing}</span>
        <RowMenuButton label={`${label} actions`} entries={entries} />
      </div>
    </RowContextMenu>
  );
}
