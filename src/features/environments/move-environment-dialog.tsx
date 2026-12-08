import { Folder, Minus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import type { StoredEnvironment } from "@/lib/ipc/schemas/environment";
import { cn } from "@/lib/utils";

import { useEnvironmentsStore } from "./store";

const NO_GROUP = "";

type MoveEnvironmentDialogProps = {
  /** The environment to move; `null` closes the dialog. */
  environment: StoredEnvironment | null;
  onClose: () => void;
};

/** "Move <name>": pick "No group" or a group; it is placed last there. */
export function MoveEnvironmentDialog({ environment, onClose }: MoveEnvironmentDialogProps) {
  return (
    <Dialog
      open={environment !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {environment && <MoveBody key={environment.id} environment={environment} onClose={onClose} />}
    </Dialog>
  );
}

function MoveBody({
  environment,
  onClose,
}: {
  environment: StoredEnvironment;
  onClose: () => void;
}) {
  const groups = useEnvironmentsStore((state) => state.groups);
  const save = useEnvironmentsStore((state) => state.save);
  const saving = useEnvironmentsStore((state) => state.saving);
  const clearError = useEnvironmentsStore((state) => state.clearError);
  const [target, setTarget] = useState(environment.groupId ?? NO_GROUP);
  const [error, setError] = useState<string | null>(null);
  const options = [
    { id: NO_GROUP, name: "No group" },
    ...groups.map((group) => ({ id: group.id, name: group.name })),
  ];

  const move = async () => {
    const groupId = target === NO_GROUP ? null : target;
    if (groupId === environment.groupId) {
      onClose();
      return;
    }
    const stored = await save({ ...environment, groupId });
    if (stored) {
      onClose();
      return;
    }
    setError(useEnvironmentsStore.getState().error?.message ?? "The environment was not moved.");
    clearError();
  };

  return (
    <DialogContent className="gap-3">
      <DialogTitle>Move {environment.name}</DialogTitle>
      <DialogDescription className="text-xs">
        It uses the variables of its new group; its own variables stay with it.
      </DialogDescription>
      <div
        role="listbox"
        aria-label="Group"
        className="max-h-64 overflow-auto rounded-md border p-1 text-xs"
      >
        {options.map((option) => {
          const selected = option.id === target;
          return (
            <div
              key={option.id}
              role="option"
              tabIndex={0}
              aria-selected={selected}
              onClick={() => {
                setTarget(option.id);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setTarget(option.id);
                }
              }}
              className={cn(
                "flex h-7 cursor-default items-center gap-1.5 rounded-sm px-2 outline-none select-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring/50",
                selected && "bg-foreground/10 font-medium hover:bg-foreground/10",
              )}
            >
              {option.id === NO_GROUP ? (
                <Minus aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              ) : (
                <Folder aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className="truncate">{option.name}</span>
            </div>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" size="sm" disabled={saving} onClick={() => void move()}>
          Move
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
