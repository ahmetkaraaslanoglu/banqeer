import { describe, expect, it } from "vitest";

import { createEmptyDraft } from "./request";
import { HistoryEntrySchema, HistoryEntrySummarySchema } from "./history";

const summary = {
  id: "h1",
  method: "GET",
  url: "{{baseUrl}}/users",
  statusCode: 200,
  durationMs: 12,
  errorCode: null,
  createdAt: "2026-12-02T10:00:00.000Z",
};

const entry = {
  ...summary,
  requestId: null,
  environmentId: "e1",
  request: createEmptyDraft(),
  statusText: "OK",
  sizeBytes: 2,
  responseHeaders: [{ key: "content-type", value: "application/json" }],
  contentType: "application/json",
  responseBody: "{}",
  responseBodyTruncated: false,
  errorMessage: null,
};

describe("HistoryEntrySummarySchema", () => {
  it("accepts successes and failures", () => {
    expect(HistoryEntrySummarySchema.parse(summary)).toEqual(summary);
    const failure = { ...summary, statusCode: null, errorCode: "network" };
    expect(HistoryEntrySummarySchema.parse(failure)).toEqual(failure);
  });

  it.each([
    ["an extra field", { ...summary, request: createEmptyDraft() }],
    ["a lower-case method", { ...summary, method: "get" }],
    ["a missing field", { ...summary, createdAt: undefined }],
  ])("rejects %s", (_label, value) => {
    expect(HistoryEntrySummarySchema.safeParse(value).success).toBe(false);
  });
});

describe("HistoryEntrySchema", () => {
  it("accepts a full entry and a failure with null response fields", () => {
    expect(HistoryEntrySchema.parse(entry)).toEqual(entry);
    const failure = {
      ...entry,
      statusCode: null,
      statusText: null,
      sizeBytes: null,
      responseHeaders: null,
      contentType: null,
      responseBody: null,
      errorCode: "network",
      errorMessage: "Could not connect to the server.",
    };
    expect(HistoryEntrySchema.parse(failure)).toEqual(failure);
  });

  it.each([
    ["an invalid draft", { ...entry, request: { ...createEmptyDraft(), method: "get" } }],
    ["headers as a map", { ...entry, responseHeaders: { a: "1" } }],
    ["an extra field", { ...entry, resolvedUrl: "https://x" }],
  ])("rejects %s", (_label, value) => {
    expect(HistoryEntrySchema.safeParse(value).success).toBe(false);
  });
});
