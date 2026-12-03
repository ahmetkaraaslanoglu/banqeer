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
};

export const useNavigationStore = create<NavigationState>()((set, get) => ({
  section: "collections",
  sidebarOpen: true,
  select: (section) => {
    set({ section, sidebarOpen: true });
  },
  toggleSidebar: () => {
    set({ sidebarOpen: !get().sidebarOpen });
  },
}));

export function sectionLabel(section: SectionId): string {
  return SECTIONS.find((entry) => entry.id === section)?.label ?? "";
}
