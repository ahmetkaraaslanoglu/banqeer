import { describe, expect, it } from "vitest";

import { HttpResponseSchema, ResponseBodySchema } from "./http";

const response = {
  executionId: "e1",
  status: 200,
  statusText: "OK",
  headers: [
    { key: "set-cookie", value: "a=1" },
    { key: "set-cookie", value: "b=2" },
  ],
  contentType: "application/json",
  body: { kind: "text", text: "{}", truncated: false },
  sizeBytes: 2,
  durationMs: 5,
  unresolvedVariables: ["token"],
  tlsVerificationDisabled: false,
  historyEntryId: null,
};

describe("ResponseBodySchema", () => {
  it.each([{ kind: "text", text: "", truncated: true }, { kind: "binary" }])(
    "accepts $kind",
    (body) => {
      expect(ResponseBodySchema.parse(body)).toEqual(body);
    },
  );

  it.each([
    ["inline binary data", { kind: "binary", data: "AA==" }],
    ["an unknown kind", { kind: "html", text: "" }],
    ["a missing flag", { kind: "text", text: "" }],
  ])("rejects %s", (_label, body) => {
    expect(ResponseBodySchema.safeParse(body).success).toBe(false);
  });
});

describe("HttpResponseSchema", () => {
  it("accepts a response", () => {
    expect(HttpResponseSchema.parse(response)).toEqual(response);
    expect(HttpResponseSchema.safeParse({ ...response, contentType: null }).success).toBe(true);
    expect(HttpResponseSchema.safeParse({ ...response, historyEntryId: "h1" }).success).toBe(true);
  });

  it.each([
    ["an extra field", { ...response, cookies: [] }],
    ["a status below 100", { ...response, status: 99 }],
    ["a negative size", { ...response, sizeBytes: -1 }],
    ["a fractional duration", { ...response, durationMs: 1.5 }],
    ["headers as a map", { ...response, headers: { a: "1" } }],
    ["a missing field", { ...response, tlsVerificationDisabled: undefined }],
  ])("rejects %s", (_label, value) => {
    expect(HttpResponseSchema.safeParse(value).success).toBe(false);
  });
});
