import { create } from "zustand";

/** A short message under the URL bar of one tab (cURL results). */
export type TabNotice = { tabId: string; message: string; tone: "info" | "error" };

/** A short result line under the Collections header. */
export type CollectionsNotice = { message: string };

export type ImportExportState = {
  curlDialogOpen: boolean;
  /** The collection waiting for the export confirmation. */
  exporting: { id: string; name: string } | null;
  tabNotice: TabNotice | null;
  collectionsNotice: CollectionsNotice | null;
  openCurlDialog: () => void;
  closeCurlDialog: () => void;
  setTabNotice: (notice: TabNotice | null) => void;
  setCollectionsNotice: (notice: CollectionsNotice | null) => void;
  setExporting: (collection: { id: string; name: string } | null) => void;
};

/** UI state of the import / export dialogs and result messages (memory only). */
export const useImportExportState = create<ImportExportState>()((set) => ({
  curlDialogOpen: false,
  exporting: null,
  tabNotice: null,
  collectionsNotice: null,
  openCurlDialog: () => {
    set({ curlDialogOpen: true });
  },
  closeCurlDialog: () => {
    set({ curlDialogOpen: false });
  },
  setTabNotice: (tabNotice) => {
    set({ tabNotice });
  },
  setCollectionsNotice: (collectionsNotice) => {
    set({ collectionsNotice });
  },
  setExporting: (exporting) => {
    set({ exporting });
  },
}));

/** The last part of a file path (either separator). */
export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** "Imported from cURL." plus the ignored options, if any. */
export function curlImportMessage(warnings: readonly string[]): string {
  return warnings.length === 0
    ? "Imported from cURL."
    : `Imported from cURL. ${warnings.join(" ")}`;
}
