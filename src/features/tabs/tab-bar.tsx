import { Plus, X } from "lucide-react";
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
import { Hint } from "@/components/ui/hint";
import { Button } from "@/components/ui/button";
import { saveOrAsk } from "@/features/collections/save-tab";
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
  const [confirming, setConfirming] = useState<Tab | null>(null);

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
        {tabs.map((tab) => (
          <TabItem
            key={tab.id}
            tab={tab}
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

type TabItemProps = { tab: Tab; active: boolean; onSelect: () => void; onClose: () => void };

function TabItem({ tab, active, onSelect, onClose }: TabItemProps) {
  const dirty = isTabDirty(tab);
  return (
    <div
      className={cn(
        "group flex max-w-52 min-w-28 shrink-0 items-center border-r text-xs",
        active ? "bg-background" : "text-muted-foreground hover:bg-background/60",
      )}
    >
      <Hint content={tab.title} whenTruncated delay={400}>
        <button
          type="button"
          role="tab"
          aria-selected={active}
          className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-2.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onClick={onSelect}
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
