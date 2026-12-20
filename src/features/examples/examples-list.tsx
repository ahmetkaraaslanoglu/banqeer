import { Tabs } from "radix-ui";
import { useEffect, useState } from "react";

import { CodeEditor } from "@/components/editor/code-editor";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { RowContextMenu, RowMenuButton, type MenuEntry } from "@/features/collections/item-menu";
import { bodyView, formatHeaders } from "@/features/response-viewer/pretty";
import { statusColor } from "@/features/response-viewer/status-style";
import { useEditorSettings } from "@/features/settings/ui-store";
import type { RequestExample } from "@/lib/ipc/schemas/example";
import { cn } from "@/lib/utils";

import { useExamplesStore } from "./store";

const EMPTY: RequestExample[] = [];

/** The saved examples of a request, under its description (ADR-0020). */
export function ExamplesList({ requestId }: { requestId: string | null }) {
  const examples = useExamplesStore((state) =>
    requestId === null ? EMPTY : (state.byRequest[requestId] ?? null),
  );
  const load = useExamplesStore((state) => state.load);
  const remove = useExamplesStore((state) => state.remove);
  const [viewing, setViewing] = useState<RequestExample | null>(null);
  const [renaming, setRenaming] = useState<RequestExample | null>(null);

  useEffect(() => {
    if (requestId !== null && examples === null) void load(requestId);
  }, [requestId, examples, load]);

  return (
    <section aria-label="Examples" className="flex max-h-[40%] shrink-0 flex-col gap-1.5">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        Examples
      </h3>
      {requestId === null ? (
        <p className="text-xs text-muted-foreground">
          Save the request to keep example responses with it.
        </p>
      ) : examples === null ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : examples.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No examples yet. Send the request and choose “Save as example” on the response.
        </p>
      ) : (
        <div role="list" aria-label="Saved examples" className="min-h-0 overflow-auto">
          {examples.map((example) => {
            const entries: MenuEntry[] = [
              { label: "Open", onSelect: () => setViewing(example) },
              { label: "Rename…", onSelect: () => setRenaming(example) },
              { label: "Delete", destructive: true, onSelect: () => void remove(example) },
            ];
            return (
              <RowContextMenu key={example.id} entries={entries}>
                <div
                  role="listitem"
                  tabIndex={0}
                  aria-label={example.name}
                  onClick={(event) => {
                    // Clicks in the row's menu bubble here through the React portal.
                    if (event.currentTarget.contains(event.target as Node)) setViewing(example);
                  }}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setViewing(example);
                    }
                  }}
                  className="group flex h-7 cursor-default items-center gap-2 rounded-md px-1.5 text-xs outline-none select-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <span
                    className={cn(
                      "w-8 shrink-0 font-mono text-[11px] font-semibold",
                      statusColor(example.statusCode),
                    )}
                  >
                    {example.statusCode}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{example.name}</span>
                  <RowMenuButton label={`${example.name} actions`} entries={entries} />
                </div>
              </RowContextMenu>
            );
          })}
        </div>
      )}
      <ExampleViewer
        example={viewing}
        onClose={() => {
          setViewing(null);
        }}
      />
      <RenameExampleDialog
        example={renaming}
        onClose={() => {
          setRenaming(null);
        }}
      />
    </section>
  );
}

/** A saved example, read only, with Body and Headers like a response. */
function ExampleViewer({
  example,
  onClose,
}: {
  example: RequestExample | null;
  onClose: () => void;
}) {
  const settings = useEditorSettings();
  const [section, setSection] = useState<"body" | "headers">("body");
  const shown = example ? bodyView(example, example.body, false) : null;
  return (
    <Dialog
      open={example !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {example && shown && (
        <DialogContent className="flex h-[min(80vh,640px)] flex-col sm:max-w-3xl">
          <DialogTitle>{example.name}</DialogTitle>
          <DialogDescription>
            <span className={cn("font-mono font-semibold", statusColor(example.statusCode))}>
              {example.statusCode} {example.statusText ?? ""}
            </span>
            {example.contentType && <span className="ml-3">{example.contentType}</span>}
          </DialogDescription>
          <Tabs.Root
            value={section}
            onValueChange={(value) => {
              if (value === "body" || value === "headers") setSection(value);
            }}
            className="flex min-h-0 flex-1 flex-col"
          >
            <Tabs.List aria-label="Example sections" className="flex h-8 gap-4 border-b">
              {(["body", "headers"] as const).map((value) => (
                <Tabs.Trigger
                  key={value}
                  value={value}
                  className="text-xs font-medium text-muted-foreground outline-none data-[state=active]:text-foreground"
                >
                  {value === "body" ? "Body" : `Headers (${String(example.headers.length)})`}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            <Tabs.Content value="body" className="flex min-h-0 flex-1 flex-col outline-none">
              <CodeEditor
                value={shown.pretty ?? example.body}
                language={shown.language}
                ariaLabel="Example body"
                readOnly
                folding
                settings={settings}
                className="min-h-0 flex-1"
              />
            </Tabs.Content>
            <Tabs.Content value="headers" className="flex min-h-0 flex-1 flex-col outline-none">
              <CodeEditor
                value={formatHeaders(example.headers)}
                ariaLabel="Example headers"
                readOnly
                settings={settings}
                className="min-h-0 flex-1"
              />
            </Tabs.Content>
          </Tabs.Root>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}

function RenameExampleDialog({
  example,
  onClose,
}: {
  example: RequestExample | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={example !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {example && <RenameContent key={example.id} example={example} onClose={onClose} />}
    </Dialog>
  );
}

function RenameContent({ example, onClose }: { example: RequestExample; onClose: () => void }) {
  const rename = useExamplesStore((state) => state.rename);
  const [name, setName] = useState(example.name);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    const ok = await rename(example, name);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <DialogContent className="max-w-sm">
      <DialogTitle>Rename example</DialogTitle>
      <DialogDescription>Give the example a name that says what it shows.</DialogDescription>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Input
          aria-label="Example name"
          value={name}
          autoFocus
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <DialogFooter className="mt-4">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy || name.trim() === ""}>
            Rename
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
