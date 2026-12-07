import { SendHorizontal, Square } from "lucide-react";
import { useState, type ClipboardEvent, type KeyboardEvent } from "react";

import { Hint } from "@/components/ui/hint";
import { VariableInput } from "@/components/editor/variable-input";
import { CopyCurlMenu } from "@/features/import-export/copy-curl-menu";
import {
  curlImportMessage,
  useImportExportState,
} from "@/features/import-export/import-export-state";
import { isCurlCommand } from "@/features/import-export/curl-text";
import { TabNotice } from "@/features/import-export/tab-notice";
import { selectTabExecution, useTabsStore, type Tab } from "@/features/tabs/store";
import { cn } from "@/lib/utils";
import { enterKey, shortcut } from "@/lib/utils/shortcut";

import { MethodPicker } from "./method-picker";
import { applyUrlText, formatUrl, urlTextMatches } from "./url-sync";

/** Method, URL, and Send / Cancel for one tab, as one compact bar. */
export function UrlBar({ tab }: { tab: Tab }) {
  const updateDraft = useTabsStore((state) => state.updateDraft);
  const send = useTabsStore((state) => state.send);
  const cancel = useTabsStore((state) => state.cancel);
  const sending = useTabsStore((state) => selectTabExecution(state, tab.id).status === "sending");
  const applyCurl = useTabsStore((state) => state.applyCurl);
  const setTabNotice = useImportExportState((state) => state.setTabNotice);
  const { draft } = tab;
  // What the user typed, kept while it still describes the draft (so `a=`
  // is not rewritten to `a`); otherwise the field shows the draft.
  const [typed, setTyped] = useState<string | null>(null);
  const shown = typed !== null && urlTextMatches(draft, typed) ? typed : formatUrl(draft);

  // A pasted cURL command replaces the request instead of being typed in.
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData("text");
    if (!isCurlCommand(text)) return;
    event.preventDefault();
    void (async () => {
      const result = await applyCurl(tab.id, text);
      setTyped(null);
      if (result) {
        setTabNotice({ tabId: tab.id, message: curlImportMessage(result.warnings), tone: "info" });
      } else {
        const message = useTabsStore.getState().error?.message ?? "This is not a cURL command.";
        useTabsStore.setState({ error: null });
        setTabNotice({ tabId: tab.id, message, tone: "error" });
      }
    })();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (!sending) void send(tab.id);
    }
  };

  return (
    <>
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <div className="flex h-8 min-w-0 flex-1 items-stretch overflow-hidden rounded-md border bg-muted/40 transition-colors focus-within:border-ring focus-within:bg-background">
          <MethodPicker
            value={draft.method}
            onChange={(method) => {
              updateDraft(tab.id, { ...draft, method });
            }}
            className="border-r"
          />
          <VariableInput
            containerClassName="flex-1"
            aria-label="URL"
            placeholder="Enter URL or paste text"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={shown}
            onChange={(event) => {
              const text = event.target.value;
              setTyped(text);
              updateDraft(tab.id, { ...draft, ...applyUrlText(draft, text) });
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            className="min-w-0 flex-1 bg-transparent px-2.5 font-mono text-[13px] outline-none placeholder:font-sans placeholder:text-muted-foreground/70"
          />
        </div>
        <CopyCurlMenu tab={tab} />
        <Hint content={sending ? null : `Send (${shortcut(enterKey())})`}>
          <button
            type="button"
            onClick={() => void (sending ? cancel(tab.id) : send(tab.id))}
            className={cn(
              "flex h-8 w-[5.5rem] shrink-0 items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              sending
                ? "border bg-background text-foreground hover:bg-muted"
                : "bg-primary text-primary-foreground hover:bg-primary/85",
            )}
          >
            {sending ? (
              <Square aria-hidden className="size-3 fill-current" />
            ) : (
              <SendHorizontal aria-hidden className="size-3.5" />
            )}
            {sending ? "Cancel" : "Send"}
          </button>
        </Hint>
      </div>
      <TabNotice tabId={tab.id} />
    </>
  );
}
