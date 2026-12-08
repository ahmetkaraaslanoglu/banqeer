import { z } from "zod";

import { invokeCommand } from "../client";
import { HttpResponseSchema, type HttpResponse } from "../schemas/http";
import type { RequestDraft } from "../schemas/request";

export type ExecuteRequestArgs = {
  /** From `newExecutionId()`, generated before sending so it can be cancelled. */
  executionId: string;
  /** The tab's current draft (may have unsaved edits). */
  request: RequestDraft;
  /** Active environment, or `null` to resolve nothing. */
  environmentId: string | null;
  /** Saved request the draft came from, for history. */
  requestId: string | null;
};

/** A new execution id (UUID v4). */
export function newExecutionId(): string {
  return crypto.randomUUID();
}

/**
 * `http_execute`: send the draft. Rejects with an `IpcError` whose code is
 * `cancelled` after `cancelRequest`, or `network` / `validation` / ... on failure.
 * HTTP 4xx/5xx are successful responses.
 */
export function executeRequest(args: ExecuteRequestArgs): Promise<HttpResponse> {
  return invokeCommand("http_execute", { ...args }, HttpResponseSchema);
}

/** `http_cancel`: abort an execution; unknown or finished ids are a no-op. */
export async function cancelRequest(executionId: string): Promise<void> {
  await invokeCommand("http_cancel", { executionId }, z.null());
}
