import { describe, expect, it } from "vitest";

import type { Environment, EnvironmentGroup } from "@/lib/ipc/schemas/environment";

import {
  describeVariable,
  lookupVariable,
  previewText,
  SECRET_MASK,
  sourceText,
} from "./variables";

const local: Environment = {
  id: "e1",
  groupId: null,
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
      source: "environment",
      groupName: null,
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
    expect(info).toEqual({ status: "resolved", preview: SECRET_MASK, source: null });
    expect(JSON.stringify(info)).not.toContain("s3cr3t");
  });
});

describe("group variables", () => {
  const buca: EnvironmentGroup = {
    id: "g1",
    name: "Buca",
    variables: [
      { id: "g1v1", key: "clientId", value: "c1", isSecret: false, enabled: true },
      { id: "g1v2", key: "baseUrl", value: "https://buca.test", isSecret: false, enabled: true },
      { id: "g1v3", key: "clientSecret", value: "group-secret", isSecret: true, enabled: true },
      { id: "g1v4", key: "old", value: "from-group", isSecret: false, enabled: true },
      { id: "g1v5", key: "off", value: "x", isSecret: false, enabled: false },
    ],
  };
  const grouped = { ...local, groupId: "g1" };

  it("falls back to the group, and the environment wins on the same key", () => {
    expect(lookupVariable("clientId", grouped, buca)).toEqual({
      status: "resolved",
      value: "c1",
      secret: false,
      source: "group",
      groupName: "Buca",
    });
    expect(lookupVariable("baseUrl", grouped, buca)).toMatchObject({
      value: "https://httpbin.org",
      source: "environment",
    });
  });

  it("lets a disabled environment variable fall through to the group", () => {
    expect(lookupVariable("old", grouped, buca)).toMatchObject({
      value: "from-group",
      source: "group",
    });
  });

  it("skips disabled group variables", () => {
    expect(lookupVariable("off", grouped, buca)).toEqual({
      status: "unresolved",
      environmentName: "Local",
    });
  });

  it("describes inherited values with their source, secrets masked", () => {
    expect(describeVariable("clientId", grouped, buca)).toEqual({
      status: "resolved",
      preview: "c1",
      source: "from Buca",
    });
    const secret = describeVariable("clientSecret", grouped, buca);
    expect(secret.preview).toBe(SECRET_MASK);
    expect(JSON.stringify(secret)).not.toContain("group-secret");
    expect(sourceText(lookupVariable("token", grouped, buca))).toBeNull();
  });
});
