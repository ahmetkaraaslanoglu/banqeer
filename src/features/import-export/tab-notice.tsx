import { X } from "lucide-react";

import { cn } from "@/lib/utils";

import { useImportExportState } from "./import-export-state";

/** The cURL result for this tab, under the URL bar, until dismissed. */
export function TabNotice({ tabId }: { tabId: string }) {
  const notice = useImportExportState((state) =>
    state.tabNotice?.tabId === tabId ? state.tabNotice : null,
  );
  const setTabNotice = useImportExportState((state) => state.setTabNotice);
  if (!notice) return null;
  return (
    <div
      role={notice.tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-center gap-2 border-b px-3 py-1 text-xs",
        notice.tone === "error"
          ? "bg-destructive/10 text-destructive"
          : "bg-muted/50 text-muted-foreground",
      )}
    >
      <p className="min-w-0 flex-1 truncate">{notice.message}</p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => {
          setTabNotice(null);
        }}
        className="flex size-5 shrink-0 items-center justify-center rounded-sm outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </div>
  );
}
