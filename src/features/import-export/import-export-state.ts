import { create } from "zustand";

export type ImportExportState = {
  curlDialogOpen: boolean;
  /** The collection waiting for the export confirmation. */
  exporting: { id: string; name: string } | null;
  openCurlDialog: () => void;
  closeCurlDialog: () => void;
  setExporting: (collection: { id: string; name: string } | null) => void;
};

/** UI state of the import / export dialogs (memory only). */
export const useImportExportState = create<ImportExportState>()((set) => ({
  curlDialogOpen: false,
  exporting: null,
  openCurlDialog: () => {
    set({ curlDialogOpen: true });
  },
  closeCurlDialog: () => {
    set({ curlDialogOpen: false });
  },
  setExporting: (exporting) => {
    set({ exporting });
  },
}));

/** The last part of a file path (either separator). */
export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The ignored cURL options as one detail line, or `null` when there are none. */
export function curlWarnings(warnings: readonly string[]): string | null {
  return warnings.length === 0 ? null : warnings.join(" ");
}
