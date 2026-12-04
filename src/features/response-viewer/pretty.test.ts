import { describe, expect, it } from "vitest";

import { bodyView, prettyJson } from "./pretty";

describe("prettyJson", () => {
  it("re-indents JSON and rejects other text", () => {
    expect(prettyJson('{"a":[1,2]}')).toBe('{\n  "a": [\n    1,\n    2\n  ]\n}');
    expect(prettyJson("  ")).toBeNull();
    expect(prettyJson("{oops")).toBeNull();
  });
});

describe("bodyView", () => {
  it("uses the content type, or the text without one", () => {
    expect(bodyView({ contentType: "application/json" }, "{}", false)).toEqual({
      language: "json",
      pretty: "{}",
    });
    expect(bodyView({ contentType: null }, "[1]", false).pretty).toBe("[\n  1\n]");
    expect(bodyView({ contentType: null }, "hello", false)).toEqual({
      language: "text",
      pretty: null,
    });
    expect(bodyView({ contentType: "text/plain" }, "{}", false)).toEqual({
      language: "text",
      pretty: null,
    });
    expect(bodyView({ contentType: "application/xml" }, "<a/>", false).language).toBe("xml");
  });

  it("does not re-indent a truncated or invalid JSON body", () => {
    expect(bodyView({ contentType: "application/json" }, '{"a":1}', true)).toEqual({
      language: "json",
      pretty: null,
    });
    expect(bodyView({ contentType: "application/json" }, "nope", false).pretty).toBeNull();
  });
});
