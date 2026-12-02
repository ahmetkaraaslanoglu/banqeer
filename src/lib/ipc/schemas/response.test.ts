import { describe, expect, it } from "vitest";

import { SavedBodySchema } from "./response";

describe("SavedBodySchema", () => {
  it("parses a saved body and is strict", () => {
    const saved = { savedPath: "/tmp/a.json", bytesWritten: 12 };
    expect(SavedBodySchema.parse(saved)).toEqual(saved);
    expect(() => SavedBodySchema.parse({ ...saved, extra: 1 })).toThrow();
    expect(() => SavedBodySchema.parse({ ...saved, bytesWritten: -1 })).toThrow();
  });
});
