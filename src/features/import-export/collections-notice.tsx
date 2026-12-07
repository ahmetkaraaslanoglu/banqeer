import { X } from "lucide-react";

import { useImportExportState } from "./import-export-state";

/** The last import / export result under the Collections header. */
export function CollectionsNotice() {
  const notice = useImportExportState((state) => state.collectionsNotice);
  const setCollectionsNotice = useImportExportState((state) => state.setCollectionsNotice);
  if (!notice) return null;
  return (
    <div
      role="status"
      className="mx-3 mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"
    >
      <p className="min-w-0 flex-1 truncate">{notice.message}</p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => {
          setCollectionsNotice(null);
        }}
        className="flex size-5 shrink-0 items-center justify-center rounded-sm outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </div>
  );
}
