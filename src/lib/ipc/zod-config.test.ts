import { describe, expect, it } from "vitest";
import { z } from "zod";

import "./zod-config";

describe("zod config", () => {
  it("disables the eval-based JIT so the CSP is not violated", () => {
    expect(z.config().jitless).toBe(true);
  });
});
