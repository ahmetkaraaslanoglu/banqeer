import { HistoryIcon, Library, Plus, SendHorizontal } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { KeyCombo } from "@/components/ui/kbd";
import { useTabsStore } from "@/features/tabs/store";
import { enterKey, modKey } from "@/lib/utils/shortcut";

import { useNavigationStore } from "./navigation";

/** The main area when no request tab is open. */
export function EmptyTab() {
  const newTab = useTabsStore((state) => state.newTab);
  const select = useNavigationStore((state) => state.select);

  return (
    <div className="flex flex-1 items-center justify-center p-6 select-none">
      <div className="flex w-full max-w-sm flex-col items-center gap-5 text-center">
        <div className="flex size-12 items-center justify-center rounded-xl border bg-muted/40">
          <SendHorizontal aria-hidden className="size-5 text-muted-foreground" />
        </div>
        <div className="flex flex-col gap-1">
          <h2 className="text-sm font-semibold">No open requests</h2>
          <p className="text-xs text-muted-foreground">
            Create a new request, or open one from your collections or history.
          </p>
        </div>
        <Button size="sm" onClick={() => newTab()}>
          <Plus aria-hidden />
          New request
        </Button>
        <div className="flex gap-2">
          <Shortcut
            label="Show Collections"
            onClick={() => {
              select("collections");
            }}
          >
            <Library aria-hidden />
            Collections
          </Shortcut>
          <Shortcut
            label="Show History"
            onClick={() => {
              select("history");
            }}
          >
            <HistoryIcon aria-hidden />
            History
          </Shortcut>
        </div>
        <dl className="grid grid-cols-[auto_auto] items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
          <dt className="text-right">Send</dt>
          <dd className="text-left">
            <KeyCombo keys={[modKey(), enterKey()]} />
          </dd>
          <dt className="text-right">Save</dt>
          <dd className="text-left">
            <KeyCombo keys={[modKey(), "S"]} />
          </dd>
        </dl>
      </div>
    </div>
  );
}

type ShortcutProps = { label: string; onClick: () => void; children: ReactNode };

function Shortcut({ label, onClick, children }: ShortcutProps) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 [&_svg]:size-3.5"
    >
      {children}
    </button>
  );
}
