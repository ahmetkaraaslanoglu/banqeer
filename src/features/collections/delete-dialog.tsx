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
import { buttonVariants } from "@/components/ui/button";

import { itemActions } from "./item-actions";
import { useTreeState } from "./tree-state";

/** Confirms deleting the item in `useTreeState().deleting`. */
export function DeleteDialog() {
  const item = useTreeState((state) => state.deleting);
  const setDeleting = useTreeState((state) => state.setDeleting);

  return (
    <AlertDialog
      open={item !== null}
      onOpenChange={(open) => {
        if (!open) setDeleting(null);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {item?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {item?.kind === "request"
              ? "This cannot be undone."
              : "Everything inside it is deleted too. This cannot be undone."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: "destructive" })}
            onClick={() => {
              if (item) void itemActions.remove(item);
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
