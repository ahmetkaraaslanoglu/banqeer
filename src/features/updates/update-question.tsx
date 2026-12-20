import { useEffect } from "react";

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

import { useUpdatesStore } from "./store";

/**
 * Starts the update checks once the app is ready and asks, one time,
 * whether to check automatically (ADR-0022).
 */
export function UpdateQuestion({ ready }: { ready: boolean }) {
  const asking = useUpdatesStore((state) => state.asking);
  const setAutoCheck = useUpdatesStore((state) => state.setAutoCheck);

  useEffect(() => {
    if (ready) void useUpdatesStore.getState().start();
  }, [ready]);

  return (
    <AlertDialog open={asking}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Check for updates automatically?</AlertDialogTitle>
          <AlertDialogDescription>
            Once a day, banqeer asks GitHub for its latest version and tells you when a new one is
            out. Nothing else is sent. You can change this in Settings → About.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => void setAutoCheck(false)}>Not now</AlertDialogCancel>
          <AlertDialogAction onClick={() => void setAutoCheck(true)}>
            Check automatically
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
