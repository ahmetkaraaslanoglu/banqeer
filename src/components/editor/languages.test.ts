import { describe, expect, it } from "vitest";

import { isJsonContentType, languageForContentType } from "./languages";

describe("languageForContentType", () => {
  it("follows the content type", () => {
    expect(languageForContentType("text/html; charset=utf-8")).toBe("html");
    expect(languageForContentType("application/xml")).toBe("xml");
    expect(languageForContentType("text/xml")).toBe("xml");
    expect(languageForContentType("application/atom+xml")).toBe("xml");
    expect(languageForContentType("application/vnd.api+json")).toBe("json");
    expect(languageForContentType("Application/JSON")).toBe("json");
    expect(languageForContentType("text/plain")).toBe("text");
    expect(languageForContentType("")).toBe("text");
    expect(languageForContentType(null)).toBe("text");
  });
});

describe("isJsonContentType", () => {
  it("accepts JSON types only", () => {
    expect(isJsonContentType("application/json; charset=utf-8")).toBe(true);
    expect(isJsonContentType("application/problem+json")).toBe(true);
    expect(isJsonContentType("text/json")).toBe(false);
    expect(isJsonContentType("text/plain")).toBe(false);
    expect(isJsonContentType(null)).toBe(false);
  });
});
