import { ChevronRight, FileDown, Folder, Library, Plus } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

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

import { DragPreview } from "@/features/drag/drag-preview";
import { usePointerDrag, type Point } from "@/features/drag/use-pointer-drag";

import { CollectionsAddMenu } from "./collections-add-menu";
import { DeleteDialog } from "./delete-dialog";
import { itemActions } from "./item-actions";
import { RowContextMenu, RowMenuButton, type MenuEntry } from "./item-menu";
import { MoveDialog } from "./move-dialog";
import { RenameInput } from "./rename-input";
import { useCollectionsStore } from "./store";
import type { TreeItem } from "./tree";
import {
  HOVER_EXPAND_MS,
  TreeDragContext,
  targetKey,
  useTreeDrag,
  type DropIndicator,
  type TreeDragApi,
} from "./tree-drag-context";
import { dropZone, planDrop, type DragItem, type DropTarget } from "./tree-drop";
import { useTreeState } from "./tree-state";

/** The Collections section of the sidebar. */
export function CollectionTree() {
  const collections = useCollectionsStore((state) => state.collections);
  const error = useCollectionsStore((state) => state.error);
  const drag = useTreeDragState();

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
        <TreeDragContext.Provider value={drag.api}>
          <div
            role="tree"
            aria-label="Collections"
            className="mt-1 min-h-0 flex-1 overflow-auto px-1.5 pb-2"
          >
            {collections.map((collection) => (
              <CollectionItem key={collection.id} collection={collection} />
            ))}
          </div>
        </TreeDragContext.Provider>
      )}
      <DragPreview point={drag.preview?.point ?? null}>
        {drag.preview?.kind === "folder" ? (
          <Folder aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        ) : null}
        <span className="truncate">{drag.preview?.name}</span>
      </DragPreview>
      <DeleteDialog />
      <MoveDialog />
      <ExportCollectionDialog />
    </div>
  );
}

/** The drag state of the tree: start, indicator, preview, and the drop. */
function useTreeDragState() {
  const [indicator, setIndicator] = useState<DropIndicator | null>(null);
  const hover = useRef<{ key: string; timer: ReturnType<typeof setTimeout> } | null>(null);

  const clearHover = () => {
    if (hover.current) clearTimeout(hover.current.timer);
    hover.current = null;
  };

  const resolve = (item: DragItem, point: Point) => {
    const element = document
      .elementFromPoint(point.x, point.y)
      ?.closest<HTMLElement>("[data-drop-target]");
    const raw = element?.dataset["dropTarget"];
    if (!element || !raw) return null;
    const target = JSON.parse(raw) as DropTarget;
    const rect = element.getBoundingClientRect();
    const fraction = rect.height > 0 ? (point.y - rect.top) / rect.height : 0.5;
    const zone = dropZone(target.kind, item.kind, fraction);
    const plan = planDrop(useCollectionsStore.getState().collections, item, target, zone);
    return plan ? { target, zone, plan } : null;
  };

  const { active, start } = usePointerDrag<DragItem>({
    onMove: (item, point) => {
      const found = resolve(item, point);
      if (!found) {
        setIndicator(null);
        clearHover();
        return;
      }
      const key = targetKey(found.target);
      setIndicator({ key, zone: found.zone });
      // Hovering a closed container opens it, so deeper targets show up.
      const containerId =
        found.target.kind === "collection"
          ? found.target.collectionId
          : found.target.kind === "folder"
            ? found.target.id
            : null;
      if (found.zone !== "into" || containerId === null) {
        clearHover();
        return;
      }
      if (hover.current?.key === key) return;
      clearHover();
      if (useTreeState.getState().expanded.has(containerId)) return;
      hover.current = {
        key,
        timer: setTimeout(() => {
          useTreeState.getState().expand(containerId);
        }, HOVER_EXPAND_MS),
      };
    },
    onDrop: (item, point) => {
      const found = resolve(item, point);
      if (!found) return;
      void useCollectionsStore
        .getState()
        .moveItem(found.plan.input)
        .then((moved) => {
          if (moved) useTreeState.getState().expand(...found.plan.expand);
        });
    },
    onEnd: () => {
      setIndicator(null);
      clearHover();
    },
  });

  const api = useMemo<TreeDragApi>(
    () => ({ start, indicator, draggingId: active?.payload.id ?? null }),
    [start, indicator, active?.payload.id],
  );
  const preview = active
    ? { point: active.point, name: active.payload.name, kind: active.payload.kind }
    : null;
  return { api, preview };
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
      drop={{ kind: "collection", collectionId: collection.id }}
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
        <RequestItem
          key={request.id}
          request={request}
          collectionId={collection.id}
          folderId={null}
          level={2}
        />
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
      drop={{
        kind: "folder",
        id: folder.id,
        collectionId: folder.collectionId,
        parentFolderId: folder.parentFolderId,
      }}
      drag={{
        kind: "folder",
        id: folder.id,
        name: folder.name,
        collectionId: folder.collectionId,
        parentFolderId: folder.parentFolderId,
      }}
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
          folderId={folder.id}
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
  drop: DropTarget;
  drag?: DragItem;
  children: ReactNode;
};

function ContainerRow({
  item,
  level,
  expanded,
  icon,
  entries,
  drop,
  drag,
  children,
}: ContainerRowProps) {
  const toggle = useTreeState((state) => state.toggle);
  return (
    <div role="none">
      <Row
        item={item}
        level={level}
        expanded={expanded}
        selected={false}
        entries={entries}
        drop={drop}
        drag={drag}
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
  folderId,
  level,
}: {
  request: RequestSummary;
  collectionId: string;
  /** The folder the request is in; `null` at the top of the collection. */
  folderId: string | null;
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
      drop={{ kind: "request", id: request.id, collectionId, parentFolderId: folderId }}
      drag={{
        kind: "request",
        id: request.id,
        name: request.name,
        collectionId,
        parentFolderId: folderId,
      }}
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
  /** What a drop on this row means. */
  drop: DropTarget;
  /** Set for rows that can be dragged (folders and requests). */
  drag?: DragItem;
  children: ReactNode;
};

function Row({
  item,
  level,
  expanded,
  selected,
  entries,
  onActivate,
  drop,
  drag,
  children,
}: RowProps) {
  const dragApi = useTreeDrag();
  const zone = dragApi?.indicator?.key === targetKey(drop) ? dragApi.indicator.zone : null;
  const dragged = drag !== undefined && dragApi?.draggingId === drag.id;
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
        data-drop-target={JSON.stringify(drop)}
        onPointerDown={(event) => {
          if (drag && !renaming) dragApi?.start(drag, event);
        }}
        onClick={(event) => {
          // Clicks in the row's menu bubble here through the React portal;
          // only clicks on the row itself activate it.
          if (!renaming && event.currentTarget.contains(event.target as Node)) onActivate();
        }}
        onKeyDown={onKeyDown}
        style={{ paddingLeft: `${String((level - 1) * 12 + 4)}px` }}
        className={cn(
          "group relative flex h-7 cursor-default items-center gap-1.5 rounded-md pr-1 text-xs outline-none select-none",
          "hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring/50",
          selected && "bg-foreground/10 hover:bg-foreground/10",
          dragged && "opacity-50",
          zone === "into" && "bg-primary/10 ring-2 ring-primary/60 hover:bg-primary/10",
          zone === "before" &&
            "before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded-full before:bg-primary",
          zone === "after" &&
            "after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary",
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
