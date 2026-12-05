import { describe, expect, it } from "vitest";

import { editorErrors, hasErrors, validateEnvironment } from "./editor-errors";

describe("validateEnvironment", () => {
  it("accepts a valid environment", () => {
    const errors = validateEnvironment("Local", [{ key: "baseUrl" }, { key: "api.v-1_x" }], [0, 1]);
    expect(hasErrors(errors)).toBe(false);
  });

  it("reports an empty name and bad keys at their displayed rows", () => {
    const errors = validateEnvironment(
      "  ",
      [{ key: "" }, { key: "has space" }, { key: "a" }, { key: "a" }],
      [0, 2, 3, 5],
    );
    expect(errors).toEqual({
      name: "Enter a name.",
      keys: {
        0: "Enter a key.",
        2: "Use letters, digits, _, ., or -.",
        5: "This key is already used.",
      },
    });
  });
});

describe("editorErrors", () => {
  it("maps name conflicts and name validation to the name field", () => {
    expect(editorErrors({ code: "conflict", message: "Name taken." }, [])).toEqual({
      name: "Name taken.",
      keys: {},
    });
    expect(
      editorErrors({ code: "validation", message: "Bad.", details: { field: "name" } }, []),
    ).toEqual({ name: "Bad.", keys: {} });
  });

  it("maps a variable key error to the displayed row", () => {
    expect(
      editorErrors(
        { code: "validation", message: "Duplicate.", details: { field: "variables.1.key" } },
        [0, 3],
      ),
    ).toEqual({ keys: { 3: "Duplicate." } });
  });

  it("shows other errors at the bottom", () => {
    expect(editorErrors({ code: "database", message: "Disk full." }, [])).toEqual({
      keys: {},
      general: "Disk full.",
    });
    expect(
      editorErrors(
        { code: "validation", message: "Bad id.", details: { field: "variables.0.id" } },
        [0],
      ),
    ).toEqual({ keys: {}, general: "Bad id." });
  });
});
