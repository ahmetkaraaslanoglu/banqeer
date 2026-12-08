import { describe, expect, it } from "vitest";

import type { Environment, EnvironmentGroup } from "@/lib/ipc/schemas/environment";
import { createEmptyDraft, type RequestDraft } from "@/lib/ipc/schemas/request";

import { resolvableTexts, secretVariablesUsed } from "./secret-variables";

function variable(key: string, isSecret: boolean, enabled = true) {
  return { id: key, key, value: "v", isSecret, enabled };
}

const environment: Environment = {
  id: "e1",
  groupId: "g1",
  name: "Admin",
  isActive: true,
  variables: [variable("token", true), variable("host", false), variable("off", true, false)],
};
const group: EnvironmentGroup = {
  id: "g1",
  name: "Buca",
  variables: [variable("clientSecret", true), variable("host", true)],
};

const draft: RequestDraft = {
  ...createEmptyDraft(),
  url: "https://{{host}}/users",
  params: [{ key: "q", value: "{{clientSecret}}", enabled: true }],
  headers: [
    { key: "X-Off", value: "{{off}}", enabled: true },
    { key: "X-Skip", value: "{{token}}", enabled: false },
  ],
  auth: { type: "bearer", token: "{{token}}" },
};

describe("secretVariablesUsed", () => {
  it("lists only secret variables used, environment before group, names only", () => {
    // host is not secret in the environment (it wins over the group's secret host);
    // off is disabled, so it is not resolved.
    expect(secretVariablesUsed(draft, environment, group)).toEqual(["clientSecret", "token"]);
  });

  it("is empty without an active environment", () => {
    expect(secretVariablesUsed(draft, null, null)).toEqual([]);
  });

  it("reads every part Rust resolves", () => {
    const texts = resolvableTexts({
      ...createEmptyDraft(),
      url: "u",
      body: {
        type: "multipart",
        parts: [
          { kind: "text", key: "k", value: "{{a}}", enabled: true },
          { kind: "file", key: "f", filePath: "/x", enabled: true },
          { kind: "text", key: "d", value: "{{b}}", enabled: false },
        ],
      },
      auth: { type: "apiKey", key: "K", value: "{{c}}", in: "header" },
    });
    expect(texts).toEqual(["u", "k", "{{a}}", "f", "K", "{{c}}"]);
    expect(
      resolvableTexts({ ...createEmptyDraft(), body: { type: "json", text: "{{j}}" } }),
    ).toContain("{{j}}");
  });
});
