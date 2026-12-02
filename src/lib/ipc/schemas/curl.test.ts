import { describe, expect, it } from "vitest";

import { CurlImportSchema } from "./curl";
import { createEmptyDraft } from "./request";

describe("CurlImportSchema", () => {
  it("parses an import result and is strict", () => {
    const result = { draft: createEmptyDraft(), warnings: ["Ignored option -o."] };
    expect(CurlImportSchema.parse(result)).toEqual(result);
    expect(() => CurlImportSchema.parse({ ...result, extra: true })).toThrow();
    expect(() => CurlImportSchema.parse({ ...result, warnings: [1] })).toThrow();
  });
});
