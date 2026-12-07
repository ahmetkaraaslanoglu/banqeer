// IPC contract tests (ADR-0005): fixtures are written by the Rust test
// `src-tauri/tests/ipc_fixtures.rs` and must parse with the Zod schemas.
import { describe, expect, it } from "vitest";
import { z } from "zod";

import appErrorFixture from "../../../fixtures/ipc/app_error.json";
import appInfoFixture from "../../../fixtures/ipc/app_info.json";
import collectionTreeFixture from "../../../fixtures/ipc/collection_tree.json";
import curlImportFixture from "../../../fixtures/ipc/curl_import.json";
import environmentFixture from "../../../fixtures/ipc/environment.json";
import environmentGroupFixture from "../../../fixtures/ipc/environment_group.json";
import historyEntryFixture from "../../../fixtures/ipc/history_entry.json";
import historySummaryFixture from "../../../fixtures/ipc/history_summary.json";
import httpResponseFixture from "../../../fixtures/ipc/http_response.json";
import httpSettingsFixture from "../../../fixtures/ipc/http_settings.json";
import uiSettingsFixture from "../../../fixtures/ipc/ui_settings.json";
import dataSettingsFixture from "../../../fixtures/ipc/data_settings.json";
import requestDraftFixture from "../../../fixtures/ipc/request_draft.json";
import savedBodyFixture from "../../../fixtures/ipc/saved_body.json";
import savedRequestFixture from "../../../fixtures/ipc/saved_request.json";
import tabStateFixture from "../../../fixtures/ipc/tab_state.json";
import { AppErrorSchema, ERROR_CODES } from "./errors";
import { AppInfoSchema } from "./schemas/app";
import { CollectionTreeListSchema, SavedRequestSchema } from "./schemas/collection";
import { CurlImportSchema } from "./schemas/curl";
import { EnvironmentGroupSchema, EnvironmentSchema } from "./schemas/environment";
import { HistoryEntrySchema, HistoryEntrySummarySchema } from "./schemas/history";
import { HttpResponseSchema } from "./schemas/http";
import { createEmptyDraft, HTTP_METHODS, RequestDraftSchema } from "./schemas/request";
import { SavedBodySchema } from "./schemas/response";
import { DataSettingsSchema, HttpSettingsSchema, UiSettingsSchema } from "./schemas/settings";
import { TabStateListSchema } from "./schemas/tab";

describe("IPC contract fixtures", () => {
  it("app_info.json matches AppInfoSchema", () => {
    expect(() => AppInfoSchema.parse(appInfoFixture)).not.toThrow();
  });

  it("app_error.json matches AppErrorSchema and covers every error code", () => {
    const errors = z.array(AppErrorSchema).parse(appErrorFixture);
    expect(errors.map((error) => error.code)).toEqual([...ERROR_CODES]);
  });

  it("http_settings.json matches HttpSettingsSchema", () => {
    const settings = z.array(HttpSettingsSchema).parse(httpSettingsFixture);
    expect(settings).toHaveLength(2);
  });

  it("request_draft.json matches RequestDraftSchema and covers every variant", () => {
    const drafts = z.array(RequestDraftSchema).parse(requestDraftFixture);
    expect(drafts[0]).toEqual(createEmptyDraft());

    const set = (values: string[]) => [...new Set(values)].sort();
    expect(set(drafts.map((draft) => draft.method))).toEqual(set([...HTTP_METHODS]));
    expect(set(drafts.map((draft) => draft.body.type))).toEqual(
      set(["none", "json", "raw", "formUrlEncoded", "multipart", "binary"]),
    );
    expect(set(drafts.map((draft) => draft.auth.type))).toEqual(
      set(["none", "basic", "bearer", "apiKey"]),
    );

    const binaryPaths = drafts.flatMap((draft) =>
      draft.body.type === "binary" ? [draft.body.filePath] : [],
    );
    expect(binaryPaths).toContain(null);
    expect(binaryPaths.some((path) => typeof path === "string")).toBe(true);

    const partKinds = drafts.flatMap((draft) =>
      draft.body.type === "multipart" ? draft.body.parts.map((part) => part.kind) : [],
    );
    expect(set(partKinds)).toEqual(["file", "text"]);

    const apiKeyLocations = drafts.flatMap((draft) =>
      draft.auth.type === "apiKey" ? [draft.auth.in] : [],
    );
    expect(set(apiKeyLocations)).toEqual(["header", "query"]);
  });

  it("environment.json matches EnvironmentSchema and covers new and stored values", () => {
    const environments = z.array(EnvironmentSchema).parse(environmentFixture);
    expect(environments.some((environment) => environment.id === null)).toBe(true);
    expect(environments.filter((environment) => environment.isActive)).toHaveLength(1);

    const variables = environments.flatMap((environment) => environment.variables);
    expect(variables.some((variable) => variable.isSecret)).toBe(true);
    expect(variables.some((variable) => !variable.enabled)).toBe(true);
    expect(variables.some((variable) => variable.id === null)).toBe(true);
    expect(environments.some((environment) => environment.groupId !== null)).toBe(true);
    expect(environments.some((environment) => environment.groupId === null)).toBe(true);
  });

  it("environment_group.json matches EnvironmentGroupSchema", () => {
    const groups = z.array(EnvironmentGroupSchema).parse(environmentGroupFixture);
    expect(groups.some((group) => group.id === null)).toBe(true);
    expect(groups.flatMap((group) => group.variables).some((v) => v.isSecret)).toBe(true);
  });

  it("http_response.json matches HttpResponseSchema and covers both body kinds", () => {
    const responses = z.array(HttpResponseSchema).parse(httpResponseFixture);
    expect(new Set(responses.map((response) => response.body.kind))).toEqual(
      new Set(["text", "binary"]),
    );
    expect(responses.some((response) => response.contentType === null)).toBe(true);
    expect(responses.some((response) => response.tlsVerificationDisabled)).toBe(true);
    expect(responses.some((response) => response.unresolvedVariables.length > 0)).toBe(true);
  });

  it("history_summary.json matches HistoryEntrySummarySchema", () => {
    const summaries = z.array(HistoryEntrySummarySchema).parse(historySummaryFixture);
    expect(summaries.some((summary) => summary.errorCode !== null)).toBe(true);
    expect(summaries.some((summary) => summary.statusCode !== null)).toBe(true);
  });

  it("history_entry.json matches HistoryEntrySchema and covers text, binary and failure", () => {
    const entries = z.array(HistoryEntrySchema).parse(historyEntryFixture);
    expect(entries.some((entry) => entry.responseBody !== null)).toBe(true);
    expect(entries.some((entry) => entry.statusCode !== null && entry.responseBody === null)).toBe(
      true,
    );
    expect(
      entries.some((entry) => entry.errorCode !== null && entry.responseHeaders === null),
    ).toBe(true);
  });

  it("collection_tree.json matches CollectionTreeSchema with nested folders", () => {
    const trees = CollectionTreeListSchema.parse(collectionTreeFixture);
    expect(trees).toHaveLength(2);
    expect(trees[0]?.folders[0]?.folders[0]?.requests).toHaveLength(1);
    expect(trees[1]?.folders).toEqual([]);
    expect(trees.some((tree) => tree.description === null)).toBe(true);
  });

  it("saved_request.json matches SavedRequestSchema at root and in a folder", () => {
    const requests = z.array(SavedRequestSchema).parse(savedRequestFixture);
    expect(requests.map((request) => request.folderId === null)).toEqual([true, false]);
  });

  it("tab_state.json matches TabStateSchema: clean, dirty and scratch tabs", () => {
    const tabs = TabStateListSchema.parse(tabStateFixture);
    expect(tabs.filter((tab) => tab.isActive)).toHaveLength(1);
    expect(tabs.some((tab) => tab.requestId !== null && tab.draft === null)).toBe(true);
    expect(tabs.some((tab) => tab.requestId !== null && tab.draft !== null)).toBe(true);
    expect(tabs.some((tab) => tab.requestId === null)).toBe(true);
  });

  it("saved_body.json matches SavedBodySchema", () => {
    expect(z.array(SavedBodySchema).parse(savedBodyFixture)).toHaveLength(1);
  });

  it("curl_import.json matches CurlImportSchema", () => {
    const results = z.array(CurlImportSchema).parse(curlImportFixture);
    expect(results[0]?.warnings.length).toBeGreaterThan(0);
  });

  it("data_settings.json matches DataSettingsSchema", () => {
    const settings = z.array(DataSettingsSchema).parse(dataSettingsFixture);
    expect(settings.map((entry) => entry.historyLimit)).toEqual([0, 100, 500, 1000]);
  });

  it("ui_settings.json matches UiSettingsSchema", () => {
    const settings = z.array(UiSettingsSchema).parse(uiSettingsFixture);
    expect(settings.map((entry) => entry.theme)).toEqual(["light", "dark", "system"]);
  });
});
