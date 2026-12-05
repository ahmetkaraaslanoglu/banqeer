import { describe, expect, it } from "vitest";

import type { Environment } from "@/lib/ipc/schemas/environment";

import { describeVariable, lookupVariable, previewText, SECRET_MASK } from "./variables";

const local: Environment = {
  id: "e1",
  name: "Local",
  isActive: true,
  variables: [
    { id: "v1", key: "baseUrl", value: "https://httpbin.org", isSecret: false, enabled: true },
    { id: "v2", key: "token", value: "s3cr3t", isSecret: true, enabled: true },
    { id: "v3", key: "old", value: "gone", isSecret: false, enabled: false },
  ],
};

describe("lookupVariable", () => {
  it("resolves an enabled variable", () => {
    expect(lookupVariable("baseUrl", local)).toEqual({
      status: "resolved",
      value: "https://httpbin.org",
      secret: false,
    });
  });

  it("is case-sensitive and skips disabled variables", () => {
    expect(lookupVariable("BaseUrl", local)).toEqual({
      status: "unresolved",
      environmentName: "Local",
    });
    expect(lookupVariable("old", local).status).toBe("unresolved");
  });

  it("reports when no environment is active", () => {
    expect(lookupVariable("baseUrl", null)).toEqual({ status: "noEnvironment" });
  });
});

describe("previewText", () => {
  it("shows values, masks secrets, and explains missing ones", () => {
    expect(previewText(lookupVariable("baseUrl", local))).toBe("https://httpbin.org");
    expect(previewText(lookupVariable("token", local))).toBe(SECRET_MASK);
    expect(previewText(lookupVariable("missing", local))).toBe("Not defined in Local");
    expect(previewText(lookupVariable("baseUrl", null))).toBe("No active environment");
  });

  it("never puts a secret value into a description", () => {
    const info = describeVariable("token", local);
    expect(info).toEqual({ status: "resolved", preview: SECRET_MASK });
    expect(JSON.stringify(info)).not.toContain("s3cr3t");
  });
});
