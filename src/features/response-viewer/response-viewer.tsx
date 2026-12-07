import { ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { Tabs } from "radix-ui";
import { useRef, useState, type ReactNode } from "react";

import type { CodeEditorHandle } from "@/components/editor/code-editor";
import { Hint } from "@/components/ui/hint";

import { useUiSettingsStore } from "@/features/settings/ui-store";
import { selectTabExecution, useTabsStore } from "@/features/tabs/store";
import type { HttpResponse } from "@/lib/ipc/schemas/http";
import { cn } from "@/lib/utils";
import { formatBytes, formatDuration } from "@/lib/utils/format";
import { dateTimeLabel } from "@/features/history/history-view";

import { bodyView, formatHeaders } from "./pretty";
import { ResponseActions } from "./response-actions";
import { ResponseBody } from "./response-body";
import { ResponseHeaders } from "./response-headers";
import { statusColor } from "./status-style";

type Section = "body" | "headers";
type View = "pretty" | "raw";

/** The active tab's send state and its last response. */
export function ResponseViewer({ tabId }: { tabId: string }) {
  const execution = useTabsStore((state) => selectTabExecution(state, tabId));
  const { status, response, error } = execution;

  return (
    <section aria-label="Response" className="flex min-h-0 flex-1 flex-col">
      {status === "sending" && <Notice>Sending…</Notice>}
      {status === "cancelled" && <Notice>Request cancelled</Notice>}
      {status === "error" && execution.fromHistory !== null && (
        <Notice>{historyNote(execution.fromHistory)}</Notice>
      )}
      {status === "error" && error && (
        <p role="alert" className="border-b px-3 py-1.5 text-xs text-destructive">
          {error.message}
        </p>
      )}
      {response ? (
        <ResponseDetails
          tabId={tabId}
          response={response}
          savedPath={execution.savedPath}
          fromHistory={execution.fromHistory}
          sending={status === "sending"}
        />
      ) : (
        status === "idle" && (
          <p className="m-auto text-sm text-muted-foreground">
            Send a request to see the response here.
          </p>
        )
      )}
    </section>
  );
}

function historyNote(createdAt: string): string {
  return `From history, ${dateTimeLabel(createdAt)}`;
}

function Notice({ children }: { children: ReactNode }) {
  return <p className="border-b px-3 py-1.5 text-xs text-muted-foreground">{children}</p>;
}

type DetailsProps = {
  tabId: string;
  response: HttpResponse;
  savedPath: string | null;
  /** `createdAt` of the history entry when the response is a recorded one. */
  fromHistory: string | null;
  sending: boolean;
};

function ResponseDetails({ tabId, response, savedPath, fromHistory, sending }: DetailsProps) {
  // Per tab, in memory only.
  const [sections, setSections] = useState<Record<string, Section>>({});
  const section = sections[tabId] ?? "body";
  // Pretty unless the user turned it off (Editor settings); the switch still works.
  const autoPretty = useUiSettingsStore((state) => state.uiSettings.editor.autoPretty);
  const [view, setView] = useState<View>(autoPretty ? "pretty" : "raw");
  // An action error belongs to the response it happened on.
  const [actionError, setActionError] = useState<{ id: string; message: string } | null>(null);

  const { body } = response;
  const text = body.kind === "text" ? body.text : "";
  const shown = bodyView(response, text, body.kind === "text" && body.truncated);
  const shownText = view === "pretty" && shown.pretty !== null ? shown.pretty : text;
  const editorRef = useRef<CodeEditorHandle>(null);
  const foldable = body.kind === "text" && text !== "" && shown.language !== "text";

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", sending && "opacity-50")}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-3 py-1.5 text-xs">
        <span
          data-testid="response-status"
          className={cn("font-mono font-semibold", statusColor(response.status))}
        >
          {response.status} {response.statusText}
        </span>
        <span className="text-muted-foreground">{formatDuration(response.durationMs)}</span>
        <span className="text-muted-foreground">{formatBytes(response.sizeBytes)}</span>
        {fromHistory !== null && (
          <span className="text-muted-foreground">{historyNote(fromHistory)}</span>
        )}
        {response.tlsVerificationDisabled && (
          <span className="text-amber-600 dark:text-amber-400">TLS verification is off</span>
        )}
        {response.unresolvedVariables.length > 0 && (
          <span className="text-amber-600 dark:text-amber-400">
            Unresolved variables: {response.unresolvedVariables.join(", ")}
          </span>
        )}
      </div>
      {actionError?.id === response.executionId && (
        <p role="alert" className="border-b px-3 py-1.5 text-xs text-destructive">
          {actionError.message}
        </p>
      )}
      <Tabs.Root
        value={section}
        onValueChange={(value) => {
          if (value === "body" || value === "headers") {
            setSections({ ...sections, [tabId]: value });
          }
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="flex h-8 shrink-0 items-stretch gap-3 border-b px-3">
          <Tabs.List aria-label="Response sections" className="flex items-stretch gap-4">
            <SectionTrigger value="body">Body</SectionTrigger>
            <SectionTrigger value="headers">
              Headers
              <span className="rounded-sm bg-muted px-1 text-[10px] font-semibold text-muted-foreground">
                {response.headers.length}
              </span>
            </SectionTrigger>
          </Tabs.List>
          <div className="ml-auto flex items-center gap-2">
            {section === "body" && foldable && (
              <div className="flex items-center">
                <IconAction label="Collapse all" onClick={() => editorRef.current?.collapseAll()}>
                  <ChevronsDownUp aria-hidden />
                </IconAction>
                <IconAction label="Expand all" onClick={() => editorRef.current?.expandAll()}>
                  <ChevronsUpDown aria-hidden />
                </IconAction>
              </div>
            )}
            {section === "body" && shown.pretty !== null && (
              <ViewSwitch view={view} onChange={setView} />
            )}
            <ResponseActions
              tabId={tabId}
              copyText={
                section === "headers"
                  ? response.headers.length > 0
                    ? formatHeaders(response.headers)
                    : null
                  : body.kind === "text"
                    ? shownText
                    : null
              }
              copyTitle={section === "headers" ? "Copy headers" : "Copy body"}
              savedPath={savedPath}
              recorded={fromHistory !== null}
              showSave={section === "body"}
              disabled={sending}
              onError={(message) => {
                setActionError(message === null ? null : { id: response.executionId, message });
              }}
            />
          </div>
        </div>
        <Tabs.Content value="body" className="flex min-h-0 flex-1 flex-col outline-none">
          <ResponseBody
            body={body}
            sizeBytes={response.sizeBytes}
            text={shownText}
            language={shown.language}
            editorRef={editorRef}
          />
        </Tabs.Content>
        <Tabs.Content value="headers" className="min-h-0 flex-1 overflow-auto outline-none">
          <ResponseHeaders headers={response.headers} />
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}

function SectionTrigger({ value, children }: { value: Section; children: ReactNode }) {
  return (
    <Tabs.Trigger
      value={value}
      className={cn(
        "relative flex items-center gap-1.5 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground",
        "after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full data-[state=active]:text-foreground data-[state=active]:after:bg-foreground",
      )}
    >
      {children}
    </Tabs.Trigger>
  );
}

function IconAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Hint content={label}>
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className="flex size-6 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 [&_svg]:size-3.5"
      >
        {children}
      </button>
    </Hint>
  );
}

function ViewSwitch({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  return (
    <div
      role="group"
      aria-label="Body view"
      className="flex h-6 items-stretch rounded-md border p-0.5 text-[11px] font-medium"
    >
      {(["pretty", "raw"] as const).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={view === option}
          onClick={() => {
            onChange(option);
          }}
          className={cn(
            "rounded-[4px] px-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            view === option
              ? "bg-muted text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {option === "pretty" ? "Pretty" : "Raw"}
        </button>
      ))}
    </div>
  );
}
