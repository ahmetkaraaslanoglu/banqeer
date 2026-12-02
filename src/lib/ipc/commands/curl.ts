import { z } from "zod";

import { invokeCommand } from "../client";
import { CurlImportSchema, type CurlImport } from "../schemas/curl";
import type { RequestDraft } from "../schemas/request";

/** `curl_import`: a draft and warnings from a cURL command (`parse` on failure). */
export function importCurl(command: string): Promise<CurlImport> {
  return invokeCommand("curl_import", { command }, CurlImportSchema);
}

export type ExportCurlArgs = {
  request: RequestDraft;
  /** Environment whose variables are resolved when `resolveVariables` is true. */
  environmentId: string | null;
  /** Resolved output can contain secrets: the UI warns first (ADR-0008). */
  resolveVariables: boolean;
};

/** `curl_export`: the draft as a single-line cURL command. */
export function exportCurl(args: ExportCurlArgs): Promise<string> {
  return invokeCommand("curl_export", { ...args }, z.string());
}
