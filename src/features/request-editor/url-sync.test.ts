import { describe, expect, it } from "vitest";

import type { KeyValue } from "@/lib/ipc/schemas/request";

import { applyUrlText, formatUrl, mergeParams, parseUrl, urlTextMatches } from "./url-sync";

const kv = (key: string, value: string, enabled = true): KeyValue => ({ key, value, enabled });

describe("formatUrl", () => {
  it("appends active params only", () => {
    expect(
      formatUrl({
        url: "https://x.io/a",
        params: [kv("a", "1"), kv("off", "2", false), kv("", ""), kv("flag", "")],
      }),
    ).toBe("https://x.io/a?a=1&flag");
  });

  it("returns the URL as is without active params", () => {
    expect(formatUrl({ url: "https://x.io/a?old=1", params: [kv("x", "1", false)] })).toBe(
      "https://x.io/a?old=1",
    );
  });

  it("escapes separators so the text parses back", () => {
    expect(formatUrl({ url: "https://x.io", params: [kv("a=b", "c&d#e=f")] })).toBe(
      "https://x.io?a%3Db=c%26d%23e=f",
    );
  });

  it("keeps the fragment last and joins a base query with &", () => {
    expect(formatUrl({ url: "https://x.io/a?old=1#top", params: [kv("q", "v")] })).toBe(
      "https://x.io/a?old=1&q=v#top",
    );
  });

  it("keeps values raw (no decoding, variables untouched)", () => {
    expect(formatUrl({ url: "{{base}}/a", params: [kv("q", "a%20b"), kv("t", "{{token}}")] })).toBe(
      "{{base}}/a?q=a%20b&t={{token}}",
    );
  });
});

describe("parseUrl", () => {
  it("splits base, query, and fragment", () => {
    expect(parseUrl("https://x.io/a?q=1&flag&e=&&x=a=b#top")).toEqual({
      url: "https://x.io/a#top",
      query: [kv("q", "1"), kv("flag", ""), kv("e", ""), kv("x", "a=b")],
    });
  });

  it("leaves text without a query alone and ignores ? in the fragment", () => {
    expect(parseUrl("https://x.io/a#x?y")).toEqual({ url: "https://x.io/a#x?y", query: [] });
    expect(parseUrl("https://x.io/a?")).toEqual({ url: "https://x.io/a", query: [] });
  });

  it("does not decode or trim", () => {
    expect(parseUrl("h?q=a%20b+c& k = v ").query).toEqual([kv("q", "a%20b+c"), kv(" k ", " v ")]);
  });
});

describe("mergeParams", () => {
  it("keeps inactive rows in place and fills active slots in order", () => {
    const existing = [kv("a", "1"), kv("off", "x", false), kv("b", "2"), kv("", "")];
    expect(mergeParams(existing, [kv("a", "9"), kv("b", "8"), kv("c", "7")])).toEqual([
      kv("a", "9"),
      kv("off", "x", false),
      kv("b", "8"),
      kv("", ""),
      kv("c", "7"),
    ]);
  });

  it("drops surplus active rows", () => {
    expect(mergeParams([kv("a", "1"), kv("off", "", false), kv("b", "2")], [])).toEqual([
      kv("off", "", false),
    ]);
  });
});

describe("round trip", () => {
  it("parses formatted text back to the same rows", () => {
    const draft = {
      url: "https://x.io/p#frag",
      params: [kv("a", "1"), kv("x", "", false), kv("b", "")],
    };
    expect(applyUrlText(draft, formatUrl(draft))).toEqual(draft);
  });

  it("keeps escaped separators stable (same bytes on the wire)", () => {
    const draft = { url: "https://x.io", params: [kv("a=", "&#")] };
    const next = applyUrlText(draft, formatUrl(draft));
    expect(next.params).toEqual([kv("a%3D", "%26%23")]);
    expect(formatUrl(next)).toBe(formatUrl(draft));
    expect(urlTextMatches(draft, formatUrl(draft))).toBe(true);
  });

  it("moves an old query string into params on edit", () => {
    expect(applyUrlText({ url: "https://x.io?a=1", params: [] }, "https://x.io?a=1")).toEqual({
      url: "https://x.io",
      params: [kv("a", "1")],
    });
  });

  it("treats a trailing = as the same URL", () => {
    const draft = { url: "https://x.io", params: [kv("a", "")] };
    expect(urlTextMatches(draft, "https://x.io?a=")).toBe(true);
    expect(urlTextMatches(draft, "https://x.io?b")).toBe(false);
  });
});
