import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { UNTITLED, useTabsStore, type Tab } from "@/features/tabs/store";

import { NEW_REQUEST } from "./item-actions";
import { LocationPicker } from "./location-picker";
import { useCollectionsStore } from "./store";
import { locationKey, locations } from "./tree";
import { useSaveAs, useTreeState } from "./tree-state";

/** "Save request": name and location for the tab in `useSaveAs().tabId`. */
export function SaveDialog() {
  const tabId = useSaveAs((state) => state.tabId);
  const close = useSaveAs((state) => state.close);
  const tab = useTabsStore((state) => state.tabs.find((entry) => entry.id === tabId));
  return (
    <Dialog
      open={tab !== undefined}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      {tab && <SaveContent key={tab.id} tab={tab} onCancel={close} />}
    </Dialog>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium">
      {label}
      <input
        value={value}
        spellCheck={false}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        className="h-8 rounded-md border bg-muted/40 px-2 text-sm font-normal outline-none focus:border-ring focus:bg-background"
      />
    </label>
  );
}

function SaveContent({ tab, onCancel }: { tab: Tab; onCancel: () => void }) {
  const collections = useCollectionsStore((state) => state.collections);
  const saveTabAs = useTabsStore((state) => state.saveTabAs);
  const options = locations(collections);
  const initialKey =
    tab.collectionId !== null
      ? locationKey({ collectionId: tab.collectionId, folderId: tab.folderId })
      : options[0]
        ? locationKey(options[0])
        : null;

  const [name, setName] = useState(tab.title === UNTITLED ? NEW_REQUEST : tab.title);
  const [selected, setSelected] = useState<string | null>(initialKey);
  const [collectionName, setCollectionName] = useState("My collection");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const target = options.find((option) => locationKey(option) === selected);
  const noCollections = collections.length === 0;
  const canSave =
    name.trim() !== "" && (noCollections ? collectionName.trim() !== "" : target !== undefined);

  const save = async () => {
    setBusy(true);
    setError(null);
    let location = target ? { collectionId: target.collectionId, folderId: target.folderId } : null;
    if (noCollections) {
      const created = await useCollectionsStore.getState().createCollection(collectionName.trim());
      if (created) {
        location = { collectionId: created.id, folderId: null };
        useTreeState.getState().expand(created.id);
      }
    }
    const saved = location ? await saveTabAs(tab.id, { ...location, name: name.trim() }) : null;
    setBusy(false);
    if (!saved) {
      const message =
        useTabsStore.getState().error?.message ??
        useCollectionsStore.getState().error?.message ??
        "The request could not be saved.";
      setError(message);
      // Shown in the dialog, not as a notification.
      useTabsStore.setState({ error: null });
      useCollectionsStore.setState({ error: null });
      return;
    }
    useTreeState.getState().expand(saved.collectionId, ...(saved.folderId ? [saved.folderId] : []));
    const { afterSave, close } = useSaveAs.getState();
    close();
    afterSave?.();
  };

  return (
    <DialogContent>
      <DialogTitle>Save request</DialogTitle>
      <DialogDescription>Choose a name and where to keep it.</DialogDescription>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave && !busy) void save();
        }}
      >
        <Field label="Name" value={name} onChange={setName} />
        {noCollections ? (
          <Field label="Collection name" value={collectionName} onChange={setCollectionName} />
        ) : (
          <LocationPicker options={options} value={selected} onChange={setSelected} />
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={!canSave || busy}>
            Save
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
