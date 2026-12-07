import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import { collectionFiles } from "./collection-files";
import { useImportExportState } from "./import-export-state";

/** The ADR-0008 warning before a collection export. */
export function ExportCollectionDialog() {
  const exporting = useImportExportState((state) => state.exporting);
  const setExporting = useImportExportState((state) => state.setExporting);
  return (
    <AlertDialog
      open={exporting !== null}
      onOpenChange={(open) => {
        if (!open) setExporting(null);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Export {exporting?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            The file includes auth values such as tokens and passwords as they are stored. Variables
            stay as {"{{name}}"}; environments are not exported.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              if (exporting) void collectionFiles.exportFile(exporting.id);
            }}
          >
            Export
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
