import { ChevronRight, FileDown, Folder, Library, Plus } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";

import { Hint } from "@/components/ui/hint";
import { METHOD_COLOR, METHOD_SHORT } from "@/features/request-editor/method-style";
import { collectionFiles } from "@/features/import-export/collection-files";
import { CollectionsNotice } from "@/features/import-export/collections-notice";
import { ExportCollectionDialog } from "@/features/import-export/export-collection-dialog";
import { useImportExportState } from "@/features/import-export/import-export-state";
import { useTabsStore } from "@/features/tabs/store";
import type {
  CollectionTree as Tree,
  FolderNode,
  RequestSummary,
} from "@/lib/ipc/schemas/collection";
import { cn } from "@/lib/utils";
import { shortcut } from "@/lib/utils/shortcut";

import { CollectionsAddMenu } from "./collections-add-menu";
import { DeleteDialog } from "./delete-dialog";
import { itemActions } from "./item-actions";
import { RowContextMenu, RowMenuButton, type MenuEntry } from "./item-menu";
import { MoveDialog } from "./move-dialog";
import { RenameInput } from "./rename-input";
import { useCollectionsStore } from "./store";
import type { TreeItem } from "./tree";
import { useTreeState } from "./tree-state";

/** The Collections section of the sidebar. */
export function CollectionTree() {
  const collections = useCollectionsStore((state) => state.collections);
  const error = useCollectionsStore((state) => state.error);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between px-3 pt-3">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Collections
        </h2>
        <CollectionsAddMenu />
      </div>
      <CollectionsNotice />
      {error && (
        <p role="alert" className="mx-3 mt-2 text-xs text-destructive">
          {error.message}
        </p>
      )}
      {collections.length === 0 ? (
        <div className="flex flex-col items-start gap-2 px-3 py-2">
          <p className="text-xs text-muted-foreground">No collections yet.</p>
          <button
            type="button"
            onClick={() => void itemActions.newCollection()}
            className="flex h-7 w-full items-center gap-2 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <Library aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            New collection
            <Plus aria-hidden className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
          </button>
          <button
            type="button"
            onClick={() => void collectionFiles.importFile()}
            className="flex h-7 w-full items-center gap-2 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <FileDown aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            Import collection
          </button>
          <p className="text-[11px] leading-snug text-muted-foreground/80">
            Collections keep saved requests, organized in folders. Press {shortcut("S")} in a tab to
            save it into one.
          </p>
        </div>
      ) : (
        <div
          role="tree"
          aria-label="Collections"
          className="mt-1 min-h-0 flex-1 overflow-auto px-1.5 pb-2"
        >
          {collections.map((collection) => (
            <CollectionItem key={collection.id} collection={collection} />
          ))}
        </div>
      )}
      <DeleteDialog />
      <MoveDialog />
      <ExportCollectionDialog />
    </div>
  );
}

function containerEntries(collectionId: string, folderId: string | null): MenuEntry[] {
  return [
    {
      label: "New request",
      onSelect: () => void itemActions.newRequest(collectionId, folderId),
    },
    { label: "New folder", onSelect: () => void itemActions.newFolder(collectionId, folderId) },
  ];
}

function commonEntries(item: TreeItem, movable: boolean): MenuEntry[] {
  const tree = useTreeState.getState();
  return [
    { label: "Rename", onSelect: () => tree.setRenaming(item.id) },
    { label: "Duplicate", onSelect: () => void itemActions.duplicate(item) },
    ...(movable ? [{ label: "Move to…", onSelect: () => tree.setMoving(item) }] : []),
    { label: "Delete", onSelect: () => tree.setDeleting(item), destructive: true },
  ];
}

function CollectionItem({ collection }: { collection: Tree }) {
  const expanded = useTreeState((state) => state.expanded.has(collection.id));
  const item: TreeItem = { kind: "collection", id: collection.id, name: collection.name };
  return (
    <ContainerRow
      item={item}
      level={1}
      expanded={expanded}
      icon={<Library aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
      entries={[
        ...containerEntries(collection.id, null),
        ...commonEntries(item, false).slice(0, -1),
        {
          label: "Export…",
          onSelect: () => {
            useImportExportState
              .getState()
              .setExporting({ id: collection.id, name: collection.name });
          },
        },
        ...commonEntries(item, false).slice(-1),
      ]}
    >
      {collection.folders.map((folder) => (
        <FolderItem key={folder.id} folder={folder} level={2} />
      ))}
      {collection.requests.map((request) => (
        <RequestItem key={request.id} request={request} collectionId={collection.id} level={2} />
      ))}
    </ContainerRow>
  );
}

function FolderItem({ folder, level }: { folder: FolderNode; level: number }) {
  const expanded = useTreeState((state) => state.expanded.has(folder.id));
  const item: TreeItem = {
    kind: "folder",
    id: folder.id,
    name: folder.name,
    collectionId: folder.collectionId,
  };
  return (
    <ContainerRow
      item={item}
      level={level}
      expanded={expanded}
      icon={<Folder aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
      entries={[...containerEntries(folder.collectionId, folder.id), ...commonEntries(item, true)]}
    >
      {folder.folders.map((child) => (
        <FolderItem key={child.id} folder={child} level={level + 1} />
      ))}
      {folder.requests.map((request) => (
        <RequestItem
          key={request.id}
          request={request}
          collectionId={folder.collectionId}
          level={level + 1}
        />
      ))}
    </ContainerRow>
  );
}

type ContainerRowProps = {
  item: TreeItem;
  level: number;
  expanded: boolean;
  icon: ReactNode;
  entries: MenuEntry[];
  children: ReactNode;
};

function ContainerRow({ item, level, expanded, icon, entries, children }: ContainerRowProps) {
  const toggle = useTreeState((state) => state.toggle);
  return (
    <div role="none">
      <Row
        item={item}
        level={level}
        expanded={expanded}
        selected={false}
        entries={entries}
        onActivate={() => {
          toggle(item.id);
        }}
      >
        <ChevronRight
          aria-hidden
          className={cn(
            "size-3 shrink-0 text-muted-foreground transition-transform",
            expanded && "rotate-90",
          )}
        />
        {icon}
      </Row>
      {expanded && <div role="group">{children}</div>}
    </div>
  );
}

function RequestItem({
  request,
  collectionId,
  level,
}: {
  request: RequestSummary;
  collectionId: string;
  level: number;
}) {
  const selected = useTabsStore(
    (state) => state.tabs.find((tab) => tab.id === state.activeTabId)?.requestId === request.id,
  );
  const openSavedRequest = useTabsStore((state) => state.openSavedRequest);
  const item: TreeItem = { kind: "request", id: request.id, name: request.name, collectionId };
  const open = () => void openSavedRequest(request.id);
  return (
    <Row
      item={item}
      level={level}
      expanded={undefined}
      selected={selected}
      entries={[{ label: "Open", onSelect: open }, ...commonEntries(item, true)]}
      onActivate={open}
    >
      <span className="size-3 shrink-0" />
      <span
        className={cn(
          "w-8 shrink-0 font-mono text-[10px] font-semibold",
          METHOD_COLOR[request.method],
        )}
      >
        {METHOD_SHORT[request.method]}
      </span>
    </Row>
  );
}

type RowProps = {
  item: TreeItem;
  level: number;
  expanded: boolean | undefined;
  selected: boolean;
  entries: MenuEntry[];
  onActivate: () => void;
  children: ReactNode;
};

function Row({ item, level, expanded, selected, entries, onActivate, children }: RowProps) {
  const renaming = useTreeState((state) => state.renaming === item.id);
  const setRenaming = useTreeState((state) => state.setRenaming);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onActivate();
    } else if (event.key === "F2") {
      event.preventDefault();
      setRenaming(item.id);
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
        aria-label={item.name}
        onClick={(event) => {
          // Clicks in the row's menu bubble here through the React portal;
          // only clicks on the row itself activate it.
          if (!renaming && event.currentTarget.contains(event.target as Node)) onActivate();
        }}
        onKeyDown={onKeyDown}
        style={{ paddingLeft: `${String((level - 1) * 12 + 4)}px` }}
        className={cn(
          "group flex h-7 cursor-default items-center gap-1.5 rounded-md pr-1 text-xs outline-none select-none",
          "hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring/50",
          selected && "bg-foreground/10 hover:bg-foreground/10",
        )}
      >
        {children}
        {renaming ? (
          <RenameInput
            initial={item.name}
            onCommit={(name) => {
              setRenaming(null);
              void itemActions.rename(item, name);
            }}
            onCancel={() => {
              setRenaming(null);
            }}
          />
        ) : (
          <Hint content={item.name} whenTruncated delay={400}>
            <span className="min-w-0 flex-1 truncate">{item.name}</span>
          </Hint>
        )}
        {!renaming && <RowMenuButton label={`${item.name} actions`} entries={entries} />}
      </div>
    </RowContextMenu>
  );
}
