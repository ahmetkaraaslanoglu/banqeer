import { useEffect } from "react";

import { useCollectionsStore } from "@/features/collections/store";
import { useEnvironmentsStore } from "@/features/environments/store";
import { useHistoryStore } from "@/features/history/store";
import { useDataStore } from "@/features/settings/data-store";
import { useSettingsStore } from "@/features/settings/store";
import { useUiSettingsStore } from "@/features/settings/ui-store";
import { useTabsStore } from "@/features/tabs/store";
import type { AppError } from "@/lib/ipc/errors";
import { toast } from "@/lib/toast";

/** A store with the shared `error` field (all feature stores have one). */
type ErrorStore = {
  getState: () => { error: AppError | null };
  setState: (partial: { error: null }) => void;
  subscribe: (listener: (state: { error: AppError | null }) => void) => () => void;
};

/** Each store and the notification title for its failures. */
const SOURCES: readonly { store: ErrorStore; title: string }[] = [
  { store: useCollectionsStore as unknown as ErrorStore, title: "Couldn't update collections" },
  { store: useEnvironmentsStore as unknown as ErrorStore, title: "Couldn't update environments" },
  { store: useHistoryStore as unknown as ErrorStore, title: "Couldn't update history" },
  { store: useTabsStore as unknown as ErrorStore, title: "Couldn't complete the request action" },
  { store: useSettingsStore as unknown as ErrorStore, title: "Couldn't save HTTP settings" },
  { store: useUiSettingsStore as unknown as ErrorStore, title: "Couldn't save the settings" },
  { store: useDataStore as unknown as ErrorStore, title: "Data action failed" },
];

/**
 * Turns store errors into notifications (bottom right) and clears them.
 * Each error waits one task first: a dialog that shows the error on its own
 * fields reads and clears it right after the failed action, and then no
 * notification is shown.
 */
export function watchStoreErrors(): () => void {
  const stops = SOURCES.map(({ store, title }) =>
    store.subscribe((state) => {
      const error = state.error;
      if (!error) return;
      setTimeout(() => {
        if (store.getState().error !== error) return;
        store.setState({ error: null });
        toast.error(title, error.message);
      }, 0);
    }),
  );
  return () => {
    for (const stop of stops) stop();
  };
}

/** Watches store errors while `enabled` (after startup, so its screen keeps them). */
export function useStoreErrorToasts(enabled: boolean) {
  useEffect(() => (enabled ? watchStoreErrors() : undefined), [enabled]);
}
