import { BookmarkPlus } from "lucide-react";
import { useState } from "react";

import { Hint } from "@/components/ui/hint";
import { useTabsStore } from "@/features/tabs/store";
import type { HttpResponse } from "@/lib/ipc/schemas/http";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

import { exampleBlocker } from "./blocker";
import { useExamplesStore } from "./store";

/** "Save as example" for the shown response of a saved request (ADR-0020). */
export function SaveExampleButton({
  tabId,
  response,
  disabled,
}: {
  tabId: string;
  response: HttpResponse;
  disabled: boolean;
}) {
  const requestId = useTabsStore(
    (state) => state.tabs.find((tab) => tab.id === tabId)?.requestId ?? null,
  );
  const create = useExamplesStore((state) => state.create);
  const [saving, setSaving] = useState(false);
  const blocker = exampleBlocker(requestId, response);

  const save = async () => {
    if (requestId === null || response.body.kind !== "text") return;
    setSaving(true);
    const name = `${String(response.status)} ${response.statusText}`.trim();
    const saved = await create({
      requestId,
      name,
      statusCode: response.status,
      statusText: response.statusText === "" ? null : response.statusText,
      headers: response.headers,
      contentType: response.contentType,
      body: response.body.text,
    });
    setSaving(false);
    if (saved) toast.success("Saved as example", `${saved.name}. Find it in the Docs tab.`);
  };

  return (
    <Hint content={blocker ?? "Keep this response as an example of the request"}>
      {/* A wrapper, so the tooltip also shows while the button is disabled. */}
      <span className="inline-flex">
        <button
          type="button"
          disabled={disabled || saving || blocker !== null}
          onClick={() => void save()}
          className={cn(
            "flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-muted-foreground outline-none",
            "hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
            "disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3.5",
          )}
        >
          <BookmarkPlus aria-hidden />
          Save as example
        </button>
      </span>
    </Hint>
  );
}
