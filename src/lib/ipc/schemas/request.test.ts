import { describe, expect, it } from "vitest";

import {
  AuthSchema,
  createEmptyDraft,
  HTTP_METHODS,
  HttpMethodSchema,
  MultipartPartSchema,
  RequestBodySchema,
  RequestDraftSchema,
} from "./request";

const row = { key: "a", value: "b", enabled: true };

describe("HttpMethodSchema", () => {
  it("accepts every upper-case method", () => {
    for (const method of HTTP_METHODS) {
      expect(HttpMethodSchema.parse(method)).toBe(method);
    }
  });

  it.each(["get", "Get", "TRACE", ""])("rejects %j", (value) => {
    expect(HttpMethodSchema.safeParse(value).success).toBe(false);
  });
});

describe("RequestBodySchema", () => {
  it.each([
    { type: "none" },
    { type: "json", text: "{}" },
    { type: "raw", text: "hi", contentType: "text/plain" },
    { type: "formUrlEncoded", fields: [row] },
    {
      type: "multipart",
      parts: [
        { kind: "text", key: "a", value: "b", enabled: true },
        { kind: "file", key: "f", filePath: "/tmp/a.png", enabled: false },
      ],
    },
    { type: "binary", filePath: null },
    { type: "binary", filePath: "/tmp/a.bin" },
  ])("accepts $type", (body) => {
    expect(RequestBodySchema.parse(body)).toEqual(body);
  });

  it.each([
    ["an unknown type", { type: "graphql" }],
    ["a missing type", { text: "" }],
    ["an extra field", { type: "none", text: "" }],
    ["a missing field", { type: "raw", text: "" }],
    ["an extra field on a row", { type: "formUrlEncoded", fields: [{ ...row, id: 1 }] }],
  ])("rejects %s", (_label, body) => {
    expect(RequestBodySchema.safeParse(body).success).toBe(false);
  });
});

describe("MultipartPartSchema", () => {
  it.each([
    ["a null file path", { kind: "file", key: "f", filePath: null, enabled: true }],
    ["an unknown kind", { kind: "blob", key: "f", enabled: true }],
    ["an extra field", { kind: "text", key: "a", value: "b", enabled: true, x: 1 }],
  ])("rejects %s", (_label, part) => {
    expect(MultipartPartSchema.safeParse(part).success).toBe(false);
  });
});

describe("AuthSchema", () => {
  it.each([
    { type: "none" },
    { type: "basic", username: "u", password: "p" },
    { type: "bearer", token: "t" },
    { type: "apiKey", key: "k", value: "v", in: "header" },
    { type: "apiKey", key: "k", value: "v", in: "query" },
  ])("accepts $type", (auth) => {
    expect(AuthSchema.parse(auth)).toEqual(auth);
  });

  it.each([
    ["an unknown type", { type: "digest" }],
    ["an unknown location", { type: "apiKey", key: "k", value: "v", in: "cookie" }],
    ["the Rust field name", { type: "apiKey", key: "k", value: "v", location: "header" }],
    ["an extra field", { type: "bearer", token: "t", scheme: "x" }],
  ])("rejects %s", (_label, auth) => {
    expect(AuthSchema.safeParse(auth).success).toBe(false);
  });
});

describe("RequestDraftSchema", () => {
  it("accepts the empty draft", () => {
    expect(RequestDraftSchema.parse(createEmptyDraft())).toEqual(createEmptyDraft());
  });

  it("rejects extra and missing fields and a lower-case method", () => {
    const draft = createEmptyDraft();
    expect(RequestDraftSchema.safeParse({ ...draft, id: "x" }).success).toBe(false);
    expect(RequestDraftSchema.safeParse({ ...draft, method: "get" }).success).toBe(false);
    const withoutAuth: Partial<typeof draft> = { ...draft };
    delete withoutAuth.auth;
    expect(RequestDraftSchema.safeParse(withoutAuth).success).toBe(false);
  });

  it("createEmptyDraft returns a new object each time", () => {
    const first = createEmptyDraft();
    first.params.push(row);
    expect(createEmptyDraft().params).toEqual([]);
  });
});
