import { create } from "zustand";

/** The independent pages shown in the sidebar. */
export const SECTIONS = [
  { id: "collections", label: "Collections" },
  { id: "environments", label: "Environments" },
  { id: "history", label: "History" },
  { id: "settings", label: "Settings" },
] as const;

export type SectionId = (typeof SECTIONS)[number]["id"];

export type NavigationState = {
  section: SectionId;
  sidebarOpen: boolean;
  /** Shows `section` in the sidebar (opening it if hidden). */
  select: (section: SectionId) => void;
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
    set({ section, sidebarOpen: true });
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
