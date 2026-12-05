import { Search, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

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
import { RowContextMenu, RowMenuButton, type MenuEntry } from "@/features/collections/item-menu";
import { METHOD_COLOR, METHOD_SHORT } from "@/features/request-editor/method-style";
import { statusColor } from "@/features/response-viewer/status-style";
import { useTabsStore } from "@/features/tabs/store";
import type { HistoryEntrySummary } from "@/lib/ipc/schemas/history";
import { cn } from "@/lib/utils";

import { displayUrl, filterEntries, groupByDay, timeLabel } from "./history-view";
import { useHistoryStore } from "./store";

/** The History section of the sidebar: sent requests, newest first. */
export function HistoryList() {
  const entries = useHistoryStore((state) => state.entries);
  const status = useHistoryStore((state) => state.status);
  const hasMore = useHistoryStore((state) => state.hasMore);
  const loadingMore = useHistoryStore((state) => state.loadingMore);
  const error = useHistoryStore((state) => state.error);
  const load = useHistoryStore((state) => state.load);
  const loadMore = useHistoryStore((state) => state.loadMore);
  const clear = useHistoryStore((state) => state.clear);
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState(false);

  // The first page loads when the section is shown; sends refresh it later.
  useEffect(() => {
    if (useHistoryStore.getState().status === "idle") void load();
  }, [load]);

  const days = useMemo(() => groupByDay(filterEntries(entries, query)), [entries, query]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between px-3 pt-3">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          History
        </h2>
        <Hint content="Clear history">
          <button
            type="button"
            aria-label="Clear history"
            disabled={entries.length === 0}
            onClick={() => {
              setConfirming(true);
            }}
            className="flex size-5 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40"
          >
            <Trash2 aria-hidden className="size-3.5" />
          </button>
        </Hint>
      </div>
      {error && (
        <p role="alert" className="mx-3 mt-2 text-xs text-destructive">
          {error.message}
        </p>
      )}

      {status === "loading" && entries.length === 0 ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">Loading…</p>
      ) : entries.length === 0 ? (
        status === "ready" && (
          <p className="px-3 py-2 text-xs text-muted-foreground">No requests sent yet.</p>
        )
      ) : (
        <>
          <div className="mx-3 mt-2 flex h-7 items-center gap-1.5 rounded-md border bg-muted/40 px-2 focus-within:border-ring focus-within:bg-background">
            <Search aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              aria-label="Filter history"
              placeholder="Filter by URL or method"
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
          <div className="mt-1 min-h-0 flex-1 overflow-auto px-1.5 pb-2">
            {days.length === 0 && (
              <p className="px-1.5 py-2 text-xs text-muted-foreground">No matches.</p>
            )}
            {days.map((day) => (
              <section key={day.key} aria-label={day.label}>
                <h3 className="px-1.5 pt-2 pb-0.5 text-[11px] font-semibold text-muted-foreground">
                  {day.label}
                </h3>
                <div role="list" aria-label={day.label}>
                  {day.entries.map((entry) => (
                    <HistoryRow key={entry.id} entry={entry} />
                  ))}
                </div>
              </section>
            ))}
            {hasMore && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadMore()}
                className="mx-1.5 mt-2 flex h-7 w-[calc(100%-0.75rem)] items-center justify-center rounded-md border text-xs font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60"
              >
                {loadingMore ? "Loading…" : "Load more"}
              </button>
            )}
          </div>
        </>
      )}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear history?</AlertDialogTitle>
            <AlertDialogDescription>
              Every recorded request and response is deleted. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "destructive" })}
              onClick={() => void clear()}
            >
              Clear history
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function HistoryRow({ entry }: { entry: HistoryEntrySummary }) {
  const openEntry = useTabsStore((state) => state.openHistoryEntry);
  const replay = useTabsStore((state) => state.replayHistoryEntry);
  const remove = useHistoryStore((state) => state.remove);
  const open = () => void openEntry(entry.id);
  const label = `${entry.method} ${entry.url}`;
  const failed = entry.statusCode === null;

  const entries: MenuEntry[] = [
    { label: "Open in new tab", onSelect: open },
    { label: "Replay", onSelect: () => void replay(entry.id) },
    { label: "Delete", destructive: true, onSelect: () => void remove(entry.id) },
  ];

  return (
    <RowContextMenu entries={entries}>
      <Hint content={`${entry.url}\n${timeLabel(entry.createdAt)}`} side="right" delay={500}>
        <div
          role="listitem"
          tabIndex={0}
          aria-label={label}
          onClick={(event) => {
            // Clicks in the row's menu bubble here through the React portal.
            if (event.currentTarget.contains(event.target as Node)) open();
          }}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              open();
            }
          }}
          className="group flex h-7 cursor-default items-center gap-1.5 rounded-md pr-1 pl-1.5 text-xs outline-none select-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <span
            className={cn(
              "w-8 shrink-0 font-mono text-[10px] font-semibold",
              METHOD_COLOR[entry.method],
            )}
          >
            {METHOD_SHORT[entry.method]}
          </span>
          <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
            {displayUrl(entry.url) || "(no URL)"}
          </span>
          <span
            className={cn(
              "shrink-0 font-mono text-[10px] font-semibold tabular-nums",
              failed ? "text-destructive" : statusColor(entry.statusCode ?? 0),
            )}
          >
            {failed ? "Error" : entry.statusCode}
          </span>
          <RowMenuButton label={`${label} actions`} entries={entries} />
        </div>
      </Hint>
    </RowContextMenu>
  );
}
