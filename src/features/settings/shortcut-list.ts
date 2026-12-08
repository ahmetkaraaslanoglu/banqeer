import { isMac } from "@/lib/utils/shortcut";

/** One shortcut; `keys` are pressed together, each shown in its own box. */
export type ShortcutEntry = { action: string; keys: string[]; note?: string };
export type ShortcutGroup = { title: string; entries: ShortcutEntry[] };

/** Every keyboard shortcut banqeer has, with the platform's keys. */
export function shortcutGroups(mac: boolean = isMac()): ShortcutGroup[] {
  const mod = mac ? "⌘" : "Ctrl";
  // macOS shows its key symbols; Windows and Linux show key names.
  const enter = mac ? "↵" : "Enter";
  const pick = (macKeys: string[], otherKeys: string[]) => (mac ? macKeys : otherKeys);
  return [
    {
      title: "Requests",
      entries: [
        { action: "Send the request", keys: [mod, enter], note: "In the URL field" },
        { action: "Save the request", keys: [mod, "S"] },
        { action: "Close the tab", keys: [mod, "W"], note: "Asks first if it has unsaved changes" },
        { action: "Close a tab with the mouse", keys: ["Middle click"], note: "On the tab" },
      ],
    },
    {
      title: "Editors",
      entries: [
        { action: "Fold the block", keys: pick(["⌘", "⌥", "["], ["Ctrl", "Shift", "["]) },
        { action: "Unfold the block", keys: pick(["⌘", "⌥", "]"], ["Ctrl", "Shift", "]"]) },
        { action: "Fold all", keys: pick(["⌃", "⌥", "["], ["Ctrl", "Alt", "["]) },
        { action: "Unfold all", keys: pick(["⌃", "⌥", "]"], ["Ctrl", "Alt", "]"]) },
        { action: "Indent", keys: ["Tab"], note: "Shift+Tab to outdent" },
        { action: "Undo", keys: [mod, "Z"] },
        { action: "Redo", keys: pick(["⌘", "⇧", "Z"], ["Ctrl", "Y"]) },
      ],
    },
    {
      title: "Sidebar",
      entries: [
        { action: "Open or expand the focused row", keys: [enter] },
        { action: "Rename the focused collection item", keys: ["F2"] },
        { action: "Clear a filter or cancel a rename", keys: ["Esc"] },
      ],
    },
  ];
}
