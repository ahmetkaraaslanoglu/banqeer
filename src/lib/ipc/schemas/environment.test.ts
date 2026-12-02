import { describe, expect, it } from "vitest";

import { EnvironmentListSchema, EnvironmentSchema, EnvironmentVariableSchema } from "./environment";

const variable = { id: "v1", key: "token", value: "t", isSecret: true, enabled: true };
const environment = { id: "e1", name: "Dev", isActive: true, variables: [variable] };

describe("EnvironmentSchema", () => {
  it("accepts stored and new environments", () => {
    expect(EnvironmentSchema.parse(environment)).toEqual(environment);
    const fresh = {
      id: null,
      name: "New",
      isActive: false,
      variables: [{ ...variable, id: null }],
    };
    expect(EnvironmentSchema.parse(fresh)).toEqual(fresh);
  });

  it.each([
    ["an extra field", { ...environment, sortOrder: 0 }],
    ["a missing field", { id: "e1", name: "Dev", variables: [] }],
    ["a wrong type", { ...environment, isActive: 1 }],
    ["an extra variable field", { ...environment, variables: [{ ...variable, x: 1 }] }],
  ])("rejects %s", (_label, value) => {
    expect(EnvironmentSchema.safeParse(value).success).toBe(false);
  });
});

describe("EnvironmentVariableSchema", () => {
  it("rejects a missing secret flag", () => {
    const { isSecret: _isSecret, ...rest } = variable;
    void _isSecret;
    expect(EnvironmentVariableSchema.safeParse(rest).success).toBe(false);
  });
});

describe("EnvironmentListSchema", () => {
  it("requires ids on stored environments", () => {
    expect(EnvironmentListSchema.safeParse([environment]).success).toBe(true);
    expect(EnvironmentListSchema.safeParse([{ ...environment, id: null }]).success).toBe(false);
  });
});
