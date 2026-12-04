import { describe, expect, it } from "vitest";

import { EMPTY_JSON, emptyAuth, rawLanguage, switchBody } from "./body-types";

describe("switchBody", () => {
  it("keeps the text between JSON and Raw", () => {
    expect(switchBody({ type: "json", text: EMPTY_JSON }, "raw")).toEqual({
      type: "raw",
      text: EMPTY_JSON,
      contentType: "text/plain",
    });
    expect(switchBody({ type: "raw", text: "a", contentType: "text/csv" }, "json")).toEqual({
      type: "json",
      text: "a",
    });
  });

  it("starts other types empty and keeps the same type", () => {
    const form = {
      type: "formUrlEncoded" as const,
      fields: [{ key: "a", value: "", enabled: true }],
    };
    expect(switchBody(form, "formUrlEncoded")).toBe(form);
    expect(switchBody(form, "json")).toEqual({ type: "json", text: EMPTY_JSON });
    expect(switchBody({ type: "raw", text: "", contentType: "text/plain" }, "json")).toEqual({
      type: "json",
      text: EMPTY_JSON,
    });
    expect(switchBody({ type: "json", text: "x" }, "multipart")).toEqual({
      type: "multipart",
      parts: [],
    });
    expect(switchBody({ type: "none" }, "binary")).toEqual({ type: "binary", filePath: null });
    expect(switchBody({ type: "json", text: "x" }, "none")).toEqual({ type: "none" });
  });
});

describe("emptyAuth", () => {
  it("creates each type empty", () => {
    expect(emptyAuth("basic")).toEqual({ type: "basic", username: "", password: "" });
    expect(emptyAuth("apiKey")).toEqual({ type: "apiKey", key: "", value: "", in: "header" });
  });
});

describe("rawLanguage", () => {
  it("follows the content type", () => {
    expect(rawLanguage("text/html; charset=utf-8")).toBe("html");
    expect(rawLanguage("application/xml")).toBe("xml");
    expect(rawLanguage("application/atom+xml")).toBe("xml");
    expect(rawLanguage("application/vnd.api+json")).toBe("json");
    expect(rawLanguage("text/plain")).toBe("text");
    expect(rawLanguage("")).toBe("text");
  });
});
