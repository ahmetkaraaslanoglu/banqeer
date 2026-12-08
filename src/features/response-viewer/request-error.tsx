import { RotateCw, Settings, Unplug } from "lucide-react";

import { useNavigationStore } from "@/app/navigation";
import { Button } from "@/components/ui/button";
import {
  selectActiveEnvironment,
  selectActiveGroup,
  useEnvironmentsStore,
} from "@/features/environments/store";
import { formatUrl } from "@/features/request-editor/url-sync";
import { useTabsStore } from "@/features/tabs/store";
import type { AppError } from "@/lib/ipc/errors";

import { attemptedAddress } from "./attempted-address";
import { describeRequestError } from "./error-text";

/**
 * A request that got no response: clearly banqeer's message, not the
 * server's (no status code, its own card), with a hint and next steps.
 */
export function RequestError({ tabId, error }: { tabId: string; error: AppError }) {
  const draft = useTabsStore((state) => state.tabs.find((tab) => tab.id === tabId)?.draft);
  const send = useTabsStore((state) => state.send);
  const environment = useEnvironmentsStore(selectActiveEnvironment);
  const group = useEnvironmentsStore(selectActiveGroup);
  const text = describeRequestError(error);
  const address = draft ? attemptedAddress(formatUrl(draft), environment, group) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b px-3 py-1.5 text-xs">
        <span className="rounded-sm border px-1.5 py-px font-mono text-[11px] font-semibold text-muted-foreground">
          No response
        </span>
        <span className="text-muted-foreground">Message from banqeer</span>
      </div>
      <div className="flex min-h-0 flex-1 overflow-auto p-6">
        <div
          role="alert"
          className="m-auto flex w-full max-w-lg flex-col gap-3 rounded-lg border border-dashed bg-muted/30 p-5"
        >
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <Unplug aria-hidden className="size-4" />
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <h3 className="text-sm font-semibold">{text.title}</h3>
              <p className="text-xs text-muted-foreground">
                banqeer couldn&apos;t get a response, so nothing here comes from the server.
              </p>
            </div>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
            <dt className="text-muted-foreground">Error</dt>
            <dd className="select-text">{error.message}</dd>
            {address && (
              <>
                <dt className="text-muted-foreground">Address</dt>
                <dd data-testid="attempted-address" className="font-mono break-all select-text">
                  {address}
                </dd>
              </>
            )}
            <dt className="text-muted-foreground">Hint</dt>
            <dd>{text.hint}</dd>
          </dl>
          <div className="flex gap-2 pt-1">
            <Button size="sm" onClick={() => void send(tabId)}>
              <RotateCw aria-hidden />
              Retry
            </Button>
            {text.action && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  useNavigationStore.getState().openSettings("general");
                }}
              >
                <Settings aria-hidden />
                {text.action}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
