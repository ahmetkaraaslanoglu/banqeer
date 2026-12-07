import { Plus } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { Hint } from "@/components/ui/hint";
import { collectionFiles } from "@/features/import-export/collection-files";
import { useImportExportState } from "@/features/import-export/import-export-state";

import { itemActions } from "./item-actions";

const ITEM =
  "flex h-7 cursor-default items-center rounded-sm px-2 text-xs outline-none select-none data-[highlighted]:bg-accent";

/** The Collections header "+": new collection, import a collection or a cURL command. */
export function CollectionsAddMenu() {
  return (
    <DropdownMenu.Root modal={false}>
      {/* The menu trigger outside, so its `data-state` (open) wins over the tooltip's. */}
      <DropdownMenu.Trigger asChild>
        <Hint content="New or import">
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
          className="z-50 min-w-44 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
          onCloseAutoFocus={(event) => {
            // Keep focus where the action put it (rename field, dialog).
            event.preventDefault();
          }}
        >
          <DropdownMenu.Item className={ITEM} onSelect={() => void itemActions.newCollection()}>
            New collection
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item className={ITEM} onSelect={() => void collectionFiles.importFile()}>
            Import collection…
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={ITEM}
            onSelect={() => {
              useImportExportState.getState().openCurlDialog();
            }}
          >
            Import cURL…
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
