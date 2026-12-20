import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type NameDialogProps = {
  open: boolean;
  title: string;
  description: string;
  submitLabel: string;
  initialName?: string;
  /** Returns whether it worked; the dialog closes only then. */
  onSubmit: (name: string) => Promise<boolean>;
  onClose: () => void;
};

/** Asks for a workspace name (create or rename). */
export function WorkspaceNameDialog(props: NameDialogProps) {
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      {props.open && <NameContent {...props} />}
    </Dialog>
  );
}

function NameContent({
  title,
  description,
  submitLabel,
  initialName = "",
  onSubmit,
  onClose,
}: NameDialogProps) {
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const ok = await onSubmit(name);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <DialogContent className="sm:max-w-sm">
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>{description}</DialogDescription>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Input
          aria-label="Workspace name"
          value={name}
          maxLength={64}
          autoFocus
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <DialogFooter className="mt-4">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy || name.trim() === ""}>
            {submitLabel}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
