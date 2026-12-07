import { SendHorizontal, Square } from "lucide-react";
import { useState, type KeyboardEvent } from "react";

import { Hint } from "@/components/ui/hint";
import { VariableInput } from "@/components/editor/variable-input";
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
  const { draft } = tab;
  // What the user typed, kept while it still describes the draft (so `a=`
  // is not rewritten to `a`); otherwise the field shows the draft.
  const [typed, setTyped] = useState<string | null>(null);
  const shown = typed !== null && urlTextMatches(draft, typed) ? typed : formatUrl(draft);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (!sending) void send(tab.id);
    }
  };

  return (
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
          className="min-w-0 flex-1 bg-transparent px-2.5 font-mono text-[13px] outline-none placeholder:font-sans placeholder:text-muted-foreground/70"
        />
      </div>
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
  );
}
