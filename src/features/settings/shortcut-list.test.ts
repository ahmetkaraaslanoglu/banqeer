import { describe, expect, it } from "vitest";

import { shortcutGroups } from "./shortcut-list";

function keysOf(mac: boolean) {
  return Object.fromEntries(
    shortcutGroups(mac).flatMap((group) =>
      group.entries.map((entry) => [entry.action, entry.keys]),
    ),
  );
}

describe("shortcutGroups", () => {
  it("uses macOS keys on a Mac", () => {
    const keys = keysOf(true);
    expect(keys["Send the request"]).toEqual(["⌘", "↵"]);
    expect(keys["Save the request"]).toEqual(["⌘", "S"]);
    expect(keys["Close the tab"]).toEqual(["⌘", "W"]);
    expect(keys["Fold the block"]).toEqual(["⌘", "⌥", "["]);
    expect(keys["Redo"]).toEqual(["⌘", "⇧", "Z"]);
  });

  it("uses Ctrl elsewhere", () => {
    const keys = keysOf(false);
    expect(keys["Send the request"]).toEqual(["Ctrl", "Enter"]);
    expect(keys["Open or expand the focused row"]).toEqual(["Enter"]);
    expect(keys["Save the request"]).toEqual(["Ctrl", "S"]);
    expect(keys["Close the tab"]).toEqual(["Ctrl", "W"]);
    expect(keys["Fold the block"]).toEqual(["Ctrl", "Shift", "["]);
    expect(keys["Redo"]).toEqual(["Ctrl", "Y"]);
  });

  it("groups shortcuts by area", () => {
    expect(shortcutGroups(true).map((group) => group.title)).toEqual([
      "Requests",
      "Editors",
      "Sidebar",
    ]);
  });
});
