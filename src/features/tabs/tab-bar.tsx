import { Plus, X } from "lucide-react";
import { useState, type PointerEvent } from "react";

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
import { Button } from "@/components/ui/button";
import { saveOrAsk } from "@/features/collections/save-tab";
import { DragPreview } from "@/features/drag/drag-preview";
import { usePointerDrag, type Point } from "@/features/drag/use-pointer-drag";
import { EnvironmentPicker } from "@/features/environments/environment-picker";
import { METHOD_COLOR, METHOD_SHORT } from "@/features/request-editor/method-style";
import { cn } from "@/lib/utils";

import { useCloseTabShortcut } from "./close-tab-shortcut";
import { isTabDirty, useTabsStore, type Tab } from "./store";

/** Open tabs, new tab, and close with an unsaved-changes confirmation. */
export function TabBar() {
  const tabs = useTabsStore((state) => state.tabs);
  const activeTabId = useTabsStore((state) => state.activeTabId);
  const setActiveTab = useTabsStore((state) => state.setActiveTab);
  const closeTab = useTabsStore((state) => state.closeTab);
  const newTab = useTabsStore((state) => state.newTab);
  const moveTab = useTabsStore((state) => state.moveTab);
  const [confirming, setConfirming] = useState<Tab | null>(null);
  // Drag to reorder: `slot` is the gap (0..tabs.length) the tab would land in.
  const [slot, setSlot] = useState<number | null>(null);

  const landing = (id: string, point: Point): { slot: number; toIndex: number } | null => {
    const element = document
      .elementFromPoint(point.x, point.y)
      ?.closest<HTMLElement>("[data-tab-index]");
    const raw = element?.dataset["tabIndex"];
    if (!element || raw === undefined) return null;
    const index = Number(raw);
    const rect = element.getBoundingClientRect();
    const gap = point.x < rect.left + rect.width / 2 ? index : index + 1;
    const from = useTabsStore.getState().tabs.findIndex((tab) => tab.id === id);
    const toIndex = gap > from ? gap - 1 : gap;
    return toIndex === from ? null : { slot: gap, toIndex };
  };

  const tabDrag = usePointerDrag<string>({
    onMove: (id, point) => {
      setSlot(landing(id, point)?.slot ?? null);
    },
    onDrop: (id, point) => {
      const target = landing(id, point);
      if (target) moveTab(id, target.toIndex);
    },
    onEnd: () => {
      setSlot(null);
    },
  });
  const draggingTab = tabs.find((tab) => tab.id === tabDrag.active?.payload);

  const requestClose = (tab: Tab) => {
    if (isTabDirty(tab)) setConfirming(tab);
    else closeTab(tab.id);
  };

  // Cmd+W / Ctrl+W: close the active tab (asking first when it has unsaved
  // changes). The tab bar is not shown on settings pages, so it does
  // nothing there.
  useCloseTabShortcut(() => {
    if (confirming !== null) return;
    const active = tabs.find((tab) => tab.id === activeTabId);
    if (active) requestClose(active);
  });

  return (
    <div className="flex h-8 shrink-0 items-stretch border-b bg-muted/40">
      <div role="tablist" aria-label="Open requests" className="flex min-w-0 overflow-x-auto">
        {tabs.map((tab, index) => (
          <TabItem
            key={tab.id}
            tab={tab}
            index={index}
            dragging={tab.id === draggingTab?.id}
            indicator={
              slot === index
                ? "left"
                : slot === index + 1 && index === tabs.length - 1
                  ? "right"
                  : null
            }
            onPointerDown={(event) => {
              tabDrag.start(tab.id, event);
            }}
            active={tab.id === activeTabId}
            onSelect={() => {
              setActiveTab(tab.id);
            }}
            onClose={() => {
              requestClose(tab);
            }}
          />
        ))}
      </div>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="New tab"
        className="mx-1 my-auto size-6 shrink-0"
        onClick={() => newTab()}
      >
        <Plus />
      </Button>
      <div className="flex-1" />
      <EnvironmentPicker />
      <DragPreview point={tabDrag.active?.point ?? null}>
        {draggingTab && (
          <>
            <span
              className={cn(
                "font-mono text-[10px] font-semibold",
                METHOD_COLOR[draggingTab.draft.method],
              )}
            >
              {METHOD_SHORT[draggingTab.draft.method]}
            </span>
            <span className="truncate">{draggingTab.title}</span>
          </>
        )}
      </DragPreview>
      <AlertDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close without saving?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirming?.title ?? "This request"} has unsaved changes. They will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="outline"
              onClick={() => {
                if (confirming) closeTab(confirming.id);
              }}
            >
              Don&apos;t save
            </AlertDialogAction>
            <AlertDialogAction
              onClick={() => {
                if (!confirming) return;
                const id = confirming.id;
                void saveOrAsk(id, () => {
                  closeTab(id);
                });
              }}
            >
              Save
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

type TabItemProps = {
  tab: Tab;
  index: number;
  active: boolean;
  dragging: boolean;
  /** Where the drop line is drawn while another tab is dragged here. */
  indicator: "left" | "right" | null;
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void;
  onSelect: () => void;
  onClose: () => void;
};

function TabItem({
  tab,
  index,
  active,
  dragging,
  indicator,
  onPointerDown,
  onSelect,
  onClose,
}: TabItemProps) {
  const dirty = isTabDirty(tab);
  return (
    <div
      data-tab-index={index}
      className={cn(
        "group relative flex max-w-52 min-w-28 shrink-0 items-center border-r text-xs",
        active ? "bg-background" : "text-muted-foreground hover:bg-background/60",
        dragging && "opacity-50",
        indicator === "left" &&
          "before:absolute before:inset-y-1 before:left-0 before:z-10 before:w-0.5 before:rounded-full before:bg-primary",
        indicator === "right" &&
          "after:absolute after:inset-y-1 after:right-0 after:z-10 after:w-0.5 after:rounded-full after:bg-primary",
      )}
    >
      <Hint content={tab.title} whenTruncated delay={400}>
        <button
          type="button"
          role="tab"
          aria-selected={active}
          className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-2.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onClick={onSelect}
          onPointerDown={onPointerDown}
          onMouseDown={(event) => {
            if (event.button === 1) event.preventDefault();
          }}
          onAuxClick={(event) => {
            if (event.button === 1) onClose();
          }}
        >
          <span
            className={cn("font-mono text-[10px] font-semibold", METHOD_COLOR[tab.draft.method])}
          >
            {METHOD_SHORT[tab.draft.method]}
          </span>
          <span className="truncate">{tab.title}</span>
          {dirty && (
            <span
              role="img"
              aria-label="Unsaved changes"
              className="size-1.5 shrink-0 rounded-full bg-foreground/60"
            />
          )}
        </button>
      </Hint>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`Close ${tab.title}`}
        className={cn(
          "mx-1 size-5 shrink-0",
          !active && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
        )}
        onClick={onClose}
      >
        <X />
      </Button>
    </div>
  );
}
