import { describe, expect, it } from "vitest";

import {
  DEFAULT_EDITOR_SETTINGS,
  DataLocationSchema,
  DataSettingsSchema,
  HttpSettingsSchema,
  UiSettingsSchema,
} from "./settings";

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

describe("UiSettingsSchema", () => {
  it("accepts the three themes and is strict", () => {
    const editor = DEFAULT_EDITOR_SETTINGS;
    for (const theme of ["light", "dark", "system"]) {
      expect(UiSettingsSchema.parse({ theme, editor })).toEqual({ theme, editor });
    }
    expect(UiSettingsSchema.safeParse({ theme: "Dark", editor }).success).toBe(false);
    expect(UiSettingsSchema.safeParse({ theme: "dark" }).success).toBe(false);
    expect(UiSettingsSchema.safeParse({ theme: "dark", editor, accent: "red" }).success).toBe(
      false,
    );
  });

  it("accepts only the offered editor values", () => {
    const base = { theme: "dark", editor: DEFAULT_EDITOR_SETTINGS };
    expect(
      UiSettingsSchema.safeParse({ ...base, editor: { ...base.editor, fontSize: 15 } }).success,
    ).toBe(false);
    expect(
      UiSettingsSchema.safeParse({ ...base, editor: { ...base.editor, tabSize: 8 } }).success,
    ).toBe(false);
    expect(
      UiSettingsSchema.safeParse({ ...base, editor: { ...base.editor, fontSize: 16, tabSize: 4 } })
        .success,
    ).toBe(true);
  });
});

describe("DataSettingsSchema / DataLocationSchema", () => {
  it("accepts the offered history limits only", () => {
    for (const historyLimit of [0, 100, 500, 1000]) {
      expect(DataSettingsSchema.parse({ historyLimit })).toEqual({ historyLimit });
    }
    expect(DataSettingsSchema.safeParse({ historyLimit: 50 }).success).toBe(false);
    expect(DataLocationSchema.parse({ dataDir: "/x" })).toEqual({ dataDir: "/x" });
    expect(DataLocationSchema.safeParse({ dataDir: "/x", extra: 1 }).success).toBe(false);
  });
});
