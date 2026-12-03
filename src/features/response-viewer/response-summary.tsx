import { selectTabExecution, useTabsStore } from "@/features/tabs/store";
import type { HttpResponse } from "@/lib/ipc/schemas/http";
import { cn } from "@/lib/utils";
import { formatBytes, formatDuration } from "@/lib/utils/format";

import { statusColor } from "./status-style";

/**
 * The active tab's send state and a plain preview of the last response.
 * Temporary until the response viewer task (CodeMirror, headers, save).
 */
export function ResponseSummary({ tabId }: { tabId: string }) {
  const execution = useTabsStore((state) => selectTabExecution(state, tabId));
  const { status, response, error } = execution;

  return (
    <section aria-label="Response" className="flex min-h-0 flex-1 flex-col">
      {status === "sending" && <Notice>Sending…</Notice>}
      {status === "cancelled" && <Notice>Request cancelled</Notice>}
      {status === "error" && error && (
        <p role="alert" className="border-b px-3 py-2 text-sm text-destructive">
          {error.message}
        </p>
      )}
      {response ? (
        <ResponseDetails response={response} dimmed={status === "sending"} />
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

function Notice({ children }: { children: string }) {
  return <p className="border-b px-3 py-2 text-sm text-muted-foreground">{children}</p>;
}

function ResponseDetails({ response, dimmed }: { response: HttpResponse; dimmed: boolean }) {
  const { body } = response;
  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", dimmed && "opacity-50")}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-3 py-2 text-sm">
        <span
          data-testid="response-status"
          className={cn("font-semibold", statusColor(response.status))}
        >
          {response.status} {response.statusText}
        </span>
        <span className="text-muted-foreground">{formatDuration(response.durationMs)}</span>
        <span className="text-muted-foreground">{formatBytes(response.sizeBytes)}</span>
        {response.tlsVerificationDisabled && (
          <span className="text-amber-600 dark:text-amber-400">TLS verification is off</span>
        )}
        {response.unresolvedVariables.length > 0 && (
          <span className="text-amber-600 dark:text-amber-400">
            Unresolved variables: {response.unresolvedVariables.join(", ")}
          </span>
        )}
      </div>
      {body.kind === "text" ? (
        <>
          {body.truncated && (
            <p className="border-b px-3 py-1 text-xs text-muted-foreground">Preview truncated</p>
          )}
          <pre
            aria-label="Response body"
            className="min-h-0 flex-1 overflow-auto p-3 font-mono text-xs whitespace-pre-wrap select-text"
          >
            {body.text}
          </pre>
        </>
      ) : (
        <p className="p-3 text-sm text-muted-foreground">
          Binary body ({formatBytes(response.sizeBytes)}), not shown
        </p>
      )}
    </div>
  );
}
