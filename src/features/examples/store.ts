import { create } from "zustand";

import * as ipc from "@/lib/ipc/commands/examples";
import { IpcError } from "@/lib/ipc/errors";
import type { ExampleInput, RequestExample } from "@/lib/ipc/schemas/example";
import { toast } from "@/lib/toast";

function message(error: unknown): string {
  return error instanceof IpcError ? error.appError.message : "Unexpected error.";
}

export type ExamplesState = {
  /** Examples per saved request id, once loaded. */
  byRequest: Readonly<Record<string, RequestExample[]>>;
  load: (requestId: string) => Promise<void>;
  /** Saves and notifies; returns the example, or `null` after a failure notice. */
  create: (input: ExampleInput) => Promise<RequestExample | null>;
  rename: (example: RequestExample, name: string) => Promise<boolean>;
  remove: (example: RequestExample) => Promise<boolean>;
};

/** Saved example responses (ADR-0020); failures become notifications. */
export const useExamplesStore = create<ExamplesState>()((set, get) => {
  const replace = (requestId: string, examples: RequestExample[]) => {
    set({ byRequest: { ...get().byRequest, [requestId]: examples } });
  };
  const current = (requestId: string) => get().byRequest[requestId] ?? [];

  return {
    byRequest: {},

    load: async (requestId) => {
      try {
        replace(requestId, await ipc.listExamples(requestId));
      } catch (error: unknown) {
        toast.error("Couldn't load the examples", message(error));
      }
    },

    create: async (input) => {
      try {
        const example = await ipc.createExample(input);
        replace(input.requestId, [...current(input.requestId), example]);
        return example;
      } catch (error: unknown) {
        toast.error("Couldn't save the example", message(error));
        return null;
      }
    },

    rename: async (example, name) => {
      try {
        const renamed = await ipc.renameExample(example.id, name);
        replace(
          example.requestId,
          current(example.requestId).map((entry) => (entry.id === renamed.id ? renamed : entry)),
        );
        return true;
      } catch (error: unknown) {
        toast.error("Couldn't rename the example", message(error));
        return false;
      }
    },

    remove: async (example) => {
      try {
        await ipc.deleteExample(example.id);
        replace(
          example.requestId,
          current(example.requestId).filter((entry) => entry.id !== example.id),
        );
        return true;
      } catch (error: unknown) {
        toast.error("Couldn't delete the example", message(error));
        return false;
      }
    },
  };
});
