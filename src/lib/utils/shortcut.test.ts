import { afterEach, describe, expect, it, vi } from "vitest";

import { enterKey, modKey, shortcut } from "./shortcut";

describe("shortcut", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses ⌘ on macOS and Ctrl+ elsewhere", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    expect(shortcut("S")).toBe("⌘S");
    vi.stubGlobal("navigator", { platform: "Win32" });
    expect(shortcut("S")).toBe("Ctrl+S");
    vi.stubGlobal("navigator", { platform: "Linux x86_64" });
    expect(shortcut("S")).toBe("Ctrl+S");
  });

  it("names the Enter key per platform", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    expect(enterKey()).toBe("↵");
    expect(modKey()).toBe("⌘");
    vi.stubGlobal("navigator", { platform: "Linux x86_64" });
    expect(enterKey()).toBe("Enter");
    expect(modKey()).toBe("Ctrl");
  });
});
