import { afterEach, describe, expect, it, vi } from "vitest";

import { shortcut } from "./shortcut";

describe("shortcut", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses ⌘ on macOS and Ctrl+ elsewhere", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    expect(shortcut("S")).toBe("⌘S");
    vi.stubGlobal("navigator", { platform: "Win32" });
    expect(shortcut("S")).toBe("Ctrl+S");
  });
});
