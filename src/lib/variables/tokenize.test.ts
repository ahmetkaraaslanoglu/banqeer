// Grammar cases mirror `src-tauri/src/variables.rs` tests.
import { describe, expect, it } from "vitest";

import { tokenize, variableNames, type VariableToken } from "./tokenize";

const text = (value: string): VariableToken => ({ kind: "text", text: value });

describe("tokenize", () => {
  it("returns plain text as one token and nothing for an empty string", () => {
    expect(tokenize("https://example.com/a")).toEqual([text("https://example.com/a")]);
    expect(tokenize("")).toEqual([]);
  });

  it("finds single and multiple references with offsets", () => {
    expect(tokenize("https://{{host}}/v{{v}}")).toEqual([
      text("https://"),
      { kind: "variable", name: "host", raw: "{{host}}", start: 8, end: 16 },
      text("/v"),
      { kind: "variable", name: "v", raw: "{{v}}", start: 18, end: 23 },
    ]);
  });

  it("ignores ASCII whitespace inside braces", () => {
    for (const input of ["{{ a }}", "{{\ta\n}}", "{{   a}}", "{{a\r\f}}"]) {
      expect(tokenize(input)).toEqual([
        { kind: "variable", name: "a", raw: input, start: 0, end: input.length },
      ]);
    }
  });

  it("does not treat non-ASCII whitespace as whitespace", () => {
    expect(tokenize("{{ a}}")).toEqual([text("{{ a}}")]);
  });

  it("accepts the full name alphabet and keeps case", () => {
    expect(variableNames("{{api_key-2.prod}} {{Token}}")).toEqual(["api_key-2.prod", "Token"]);
  });

  it.each(["{{}}", "{{ }}", "{{ a b }}", "{{a", "{{a}", "{a}", "{{a!}}", "}}a{{"])(
    "keeps %j literal",
    (input) => {
      expect(tokenize(input)).toEqual([text(input)]);
      expect(variableNames(input)).toEqual([]);
    },
  );

  it("resolves the inner reference of triple braces", () => {
    expect(tokenize("{{{a}}}")).toEqual([
      text("{"),
      { kind: "variable", name: "a", raw: "{{a}}", start: 1, end: 6 },
      text("}"),
    ]);
    expect(tokenize("{{{{a}}")).toEqual([
      text("{{"),
      { kind: "variable", name: "a", raw: "{{a}}", start: 2, end: 7 },
    ]);
  });

  it("uses UTF-16 offsets with non-ASCII text", () => {
    const input = "çğü 🚀{{ad}}ş";
    const tokens = tokenize(input);
    expect(tokens).toEqual([
      text("çğü 🚀"),
      { kind: "variable", name: "ad", raw: "{{ad}}", start: 6, end: 12 },
      text("ş"),
    ]);
    const variable = tokens[1];
    if (variable?.kind !== "variable") throw new Error("expected a variable token");
    expect(input.slice(variable.start, variable.end)).toBe("{{ad}}");
  });
});

describe("variableNames", () => {
  it("deduplicates in order of first occurrence", () => {
    expect(variableNames("{{b}} {{a}} {{ b }} {{}} {{c}")).toEqual(["b", "a"]);
  });
});
