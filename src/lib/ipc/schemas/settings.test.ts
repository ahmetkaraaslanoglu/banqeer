import { describe, expect, it } from "vitest";

import { HttpSettingsSchema } from "./settings";

const valid = { timeoutMs: 0, followRedirects: true, verifyTls: true };

describe("HttpSettingsSchema", () => {
  it("accepts valid settings", () => {
    expect(HttpSettingsSchema.parse(valid)).toEqual(valid);
    expect(
      HttpSettingsSchema.safeParse({ ...valid, timeoutMs: Number.MAX_SAFE_INTEGER }).success,
    ).toBe(true);
  });

  it.each([
    ["a negative timeout", { ...valid, timeoutMs: -1 }],
    ["a fractional timeout", { ...valid, timeoutMs: 1.5 }],
    ["a timeout above the safe integer range", { ...valid, timeoutMs: 2 ** 53 }],
    ["a missing field", { timeoutMs: 0, followRedirects: true }],
    ["an extra field", { ...valid, proxy: "http://proxy" }],
    ["a wrong type", { ...valid, verifyTls: "yes" }],
  ])("rejects %s", (_label, value) => {
    expect(HttpSettingsSchema.safeParse(value).success).toBe(false);
  });
});
