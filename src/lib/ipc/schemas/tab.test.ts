import { describe, expect, it } from "vitest";

import { createEmptyDraft } from "./request";
import { TabStateSchema } from "./tab";

const tab = {
  id: "t1",
  requestId: null,
  title: "Untitled request",
  draft: createEmptyDraft(),
  position: 0,
  isActive: true,
};

describe("TabStateSchema", () => {
  it("accepts a scratch tab and a clean linked tab", () => {
    expect(TabStateSchema.parse(tab)).toEqual(tab);
    const clean = { ...tab, requestId: "r1", draft: null };
    expect(TabStateSchema.parse(clean)).toEqual(clean);
  });

  it("is strict", () => {
    expect(() => TabStateSchema.parse({ ...tab, response: {} })).toThrow();
    expect(() => TabStateSchema.parse({ ...tab, position: 1.5 })).toThrow();
    expect(() => TabStateSchema.parse({ ...tab, draft: { url: "x" } })).toThrow();
  });
});
