import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";

import { itemActions } from "./item-actions";
import { LocationPicker } from "./location-picker";
import { useCollectionsStore } from "./store";
import { locationKey, locations, type TreeItem } from "./tree";
import { useTreeState } from "./tree-state";

/** Moves the item in `useTreeState().moving` to the end of another place. */
export function MoveDialog() {
  const item = useTreeState((state) => state.moving);
  const setMoving = useTreeState((state) => state.setMoving);
  return (
    <Dialog
      open={item !== null}
      onOpenChange={(open) => {
        if (!open) setMoving(null);
      }}
    >
      {item && (
        <MoveContent
          key={item.id}
          item={item}
          onDone={() => {
            setMoving(null);
          }}
        />
      )}
    </Dialog>
  );
}

function MoveContent({ item, onDone }: { item: TreeItem; onDone: () => void }) {
  const collections = useCollectionsStore((state) => state.collections);
  const options = locations(collections, item.kind === "folder" ? item.id : undefined);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const target = options.find((option) => locationKey(option) === selected);

  const move = async () => {
    if (!target) return;
    setBusy(true);
    const moved = await itemActions.move(item, target);
    setBusy(false);
    if (moved) {
      onDone();
      return;
    }
    // Shown in the dialog, not as a notification.
    setError(useCollectionsStore.getState().error?.message ?? "The item could not be moved.");
    useCollectionsStore.setState({ error: null });
  };

  return (
    <DialogContent>
      <DialogTitle>Move {item.name}</DialogTitle>
      <DialogDescription>
        Choose a collection or folder. The item goes to its end.
      </DialogDescription>
      <LocationPicker options={options} value={selected} onChange={setSelected} />
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button size="sm" disabled={!target || busy} onClick={() => void move()}>
          Move
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
