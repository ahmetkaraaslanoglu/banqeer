import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { useNavigationStore } from "@/app/navigation";
import { useTabsStore } from "@/features/tabs/store";

import { curlImportMessage, useImportExportState } from "./import-export-state";

/** "Import cURL": paste a command, open it in a new tab. */
export function CurlImportDialog() {
  const open = useImportExportState((state) => state.curlDialogOpen);
  const close = useImportExportState((state) => state.closeCurlDialog);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      {open && <DialogBody onClose={close} />}
    </Dialog>
  );
}

function DialogBody({ onClose }: { onClose: () => void }) {
  const openFromCurl = useTabsStore((state) => state.openFromCurl);
  const setTabNotice = useImportExportState((state) => state.setTabNotice);
  const [command, setCommand] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    const result = await openFromCurl(command);
    setBusy(false);
    if (!result) {
      setError(useTabsStore.getState().error?.message ?? "This is not a cURL command.");
      useTabsStore.setState({ error: null });
      return;
    }
    setTabNotice({
      tabId: result.tabId,
      message: curlImportMessage(result.warnings),
      tone: "info",
    });
    useNavigationStore.getState().select("collections");
    onClose();
  };

  return (
    <DialogContent className="gap-3 sm:max-w-xl">
      <DialogTitle>Import cURL</DialogTitle>
      <DialogDescription className="text-xs">
        Paste a cURL command, for example from your browser&apos;s &quot;Copy as cURL&quot;. It
        opens in a new tab.
      </DialogDescription>
      <textarea
        aria-label="cURL command"
        value={command}
        spellCheck={false}
        autoFocus
        rows={6}
        placeholder="curl https://api.example.com/items -H 'Accept: application/json'"
        onChange={(event) => {
          setCommand(event.target.value);
          setError(null);
        }}
        className="min-h-32 resize-y rounded-md border bg-muted/40 p-2.5 font-mono text-xs outline-none focus:border-ring focus:bg-background"
      />
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy || command.trim() === ""}
          onClick={() => void submit()}
        >
          Import
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
