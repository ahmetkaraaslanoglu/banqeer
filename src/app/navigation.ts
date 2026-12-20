import { create } from "zustand";

/** The independent pages shown in the sidebar. */
export const SECTIONS = [
  { id: "collections", label: "Collections" },
  { id: "environments", label: "Environments" },
  { id: "history", label: "History" },
  { id: "settings", label: "Settings" },
] as const;

export type SectionId = (typeof SECTIONS)[number]["id"];

/** The pages of the Settings section, shown in the main area. */
export const SETTINGS_PAGES = [
  { id: "general", label: "General" },
  { id: "editor", label: "Editor" },
  { id: "appearance", label: "Appearance" },
  { id: "workspaces", label: "Workspaces" },
  { id: "data", label: "Data" },
  { id: "import-export", label: "Import & export" },
  { id: "shortcuts", label: "Shortcuts" },
  { id: "about", label: "About" },
] as const;

export type SettingsPageId = (typeof SETTINGS_PAGES)[number]["id"];

/** What the main area shows: the request tabs or a settings page. */
export type MainView = "tabs" | "settings";

export type NavigationState = {
  section: SectionId;
  sidebarOpen: boolean;
  /**
   * Shows `section` in the sidebar (opening it if hidden). Settings fills
   * the main area, starting at General; any other section shows the
   * request tabs.
   */
  select: (section: SectionId) => void;
  /** Follows the section: "settings" exactly while Settings is selected. */
  mainView: MainView;
  settingsPage: SettingsPageId;
  /** Opens a settings page (and the Settings section). */
  openSettings: (page?: SettingsPageId) => void;
  /** Hides or shows the sidebar. */
  toggleSidebar: () => void;
  /** The request editor's share of the editor / response split (memory only). */
  editorShare: number;
  /** Sets the share, clamped to `MIN_EDITOR_SHARE`..`MAX_EDITOR_SHARE`. */
  setEditorShare: (share: number) => void;
};

export const DEFAULT_EDITOR_SHARE = 0.5;
export const MIN_EDITOR_SHARE = 0.2;
export const MAX_EDITOR_SHARE = 0.8;

export function clampShare(share: number): number {
  if (Number.isNaN(share)) return DEFAULT_EDITOR_SHARE;
  return Math.min(MAX_EDITOR_SHARE, Math.max(MIN_EDITOR_SHARE, share));
}

export const useNavigationStore = create<NavigationState>()((set, get) => ({
  section: "collections",
  sidebarOpen: true,
  select: (section) => {
    if (section === "settings") {
      set({ section, sidebarOpen: true, mainView: "settings", settingsPage: "general" });
    } else {
      set({ section, sidebarOpen: true, mainView: "tabs" });
    }
  },
  mainView: "tabs",
  settingsPage: "general",
  openSettings: (page = "general") => {
    set({ section: "settings", sidebarOpen: true, mainView: "settings", settingsPage: page });
  },
  toggleSidebar: () => {
    set({ sidebarOpen: !get().sidebarOpen });
  },
  editorShare: DEFAULT_EDITOR_SHARE,
  setEditorShare: (share) => {
    set({ editorShare: clampShare(share) });
  },
}));

export function sectionLabel(section: SectionId): string {
  return SECTIONS.find((entry) => entry.id === section)?.label ?? "";
}

export function settingsPageLabel(page: SettingsPageId): string {
  return SETTINGS_PAGES.find((entry) => entry.id === page)?.label ?? "";
}
