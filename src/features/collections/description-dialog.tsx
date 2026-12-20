import { useState } from "react";

import { MarkdownField } from "@/components/markdown/markdown-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";

import { useCollectionsStore } from "./store";
import { storedDescription, type TreeItem } from "./tree";
import { useTreeState } from "./tree-state";

/** Edits the description of `useTreeState().describing` (ADR-0020). */
export function DescriptionDialog() {
  const item = useTreeState((state) => state.describing);
  const setDescribing = useTreeState((state) => state.setDescribing);
  return (
    <Dialog
      open={item !== null}
      onOpenChange={(open) => {
        if (!open) setDescribing(null);
      }}
    >
      {item && (
        <DescriptionContent
          key={item.id}
          item={item}
          onDone={() => {
            setDescribing(null);
          }}
        />
      )}
    </Dialog>
  );
}

function DescriptionContent({ item, onDone }: { item: TreeItem; onDone: () => void }) {
  const collections = useCollectionsStore((state) => state.collections);
  const initial = storedDescription(collections, item);
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    const store = useCollectionsStore.getState();
    const value = text.trim() === "" ? null : text;
    const saved =
      item.kind === "collection"
        ? await store.updateCollection(item.id, item.name, value)
        : await store.setFolderDescription(item.id, value);
    setBusy(false);
    if (saved) {
      onDone();
      return;
    }
    // Shown in the dialog, not as a notification.
    setError(
      useCollectionsStore.getState().error?.message ?? "The description could not be saved.",
    );
    useCollectionsStore.setState({ error: null });
  };

  return (
    <DialogContent className="flex h-[min(80vh,560px)] flex-col sm:max-w-2xl">
      <DialogTitle>Description of {item.name}</DialogTitle>
      <DialogDescription>
        Explain what this {item.kind} is for. Markdown is supported.
      </DialogDescription>
      <MarkdownField
        label={`Description of ${item.name}`}
        value={text}
        onChange={setText}
        className="min-h-0"
      />
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button size="sm" disabled={busy || text === initial} onClick={() => void save()}>
          Save
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
