import { describe, expect, it } from "vitest";

import { firstFreeName } from "./names";

describe("firstFreeName", () => {
  it("returns the base when it is free", () => {
    expect(firstFreeName("New environment", ["Local"])).toBe("New environment");
  });

  it("counts up from 2", () => {
    expect(firstFreeName("New environment", ["New environment"])).toBe("New environment 2");
    expect(firstFreeName("Local Copy", ["Local Copy", "Local Copy 2", "Local Copy 4"])).toBe(
      "Local Copy 3",
    );
  });

  it("compares exactly, as the unique name column does", () => {
    expect(firstFreeName("Local", ["local"])).toBe("Local");
  });
});
