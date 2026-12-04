import { MoreHorizontal } from "lucide-react";
import { ContextMenu, DropdownMenu } from "radix-ui";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type MenuEntry = { label: string; onSelect: () => void; destructive?: boolean };

const CONTENT = "z-50 min-w-40 rounded-md border bg-popover p-1 text-popover-foreground shadow-md";
const ITEM =
  "flex h-7 cursor-default items-center rounded-sm px-2 text-xs outline-none select-none data-[highlighted]:bg-accent";

function itemClass(entry: MenuEntry) {
  return cn(ITEM, entry.destructive && "text-destructive data-[highlighted]:text-destructive");
}

/** Right-click menu around a row. */
export function RowContextMenu({
  entries,
  children,
}: {
  entries: MenuEntry[];
  children: ReactNode;
}) {
  return (
    <ContextMenu.Root modal={false}>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content
          className={CONTENT}
          onCloseAutoFocus={(event) => {
            // Keep focus where the action put it (e.g. the rename field).
            event.preventDefault();
          }}
        >
          {entries.map((entry) => (
            <ContextMenu.Item
              key={entry.label}
              onSelect={entry.onSelect}
              className={itemClass(entry)}
            >
              {entry.label}
            </ContextMenu.Item>
          ))}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

/** The "…" button of a row, with the same entries. */
export function RowMenuButton({ label, entries }: { label: string; entries: MenuEntry[] }) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        aria-label={label}
        onClick={(event) => {
          event.stopPropagation();
        }}
        className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground opacity-0 outline-none group-hover:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:opacity-100"
      >
        <MoreHorizontal aria-hidden className="size-3.5" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          className={CONTENT}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
        >
          {entries.map((entry) => (
            <DropdownMenu.Item
              key={entry.label}
              onSelect={entry.onSelect}
              className={itemClass(entry)}
            >
              {entry.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
