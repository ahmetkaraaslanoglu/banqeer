import { create } from "zustand";

import {
  deleteEnvironment,
  listEnvironments,
  saveEnvironment,
  setActiveEnvironment,
} from "@/lib/ipc/commands/environments";
import { IpcError, type AppError } from "@/lib/ipc/errors";
import type { Environment, StoredEnvironment } from "@/lib/ipc/schemas/environment";

export type EnvironmentsStatus = "idle" | "loading" | "ready" | "error";

export type EnvironmentsState = {
  environments: StoredEnvironment[];
  status: EnvironmentsStatus;
  saving: boolean;
  error: AppError | null;
  /** Loads every environment from Rust. */
  load: () => Promise<void>;
  /** Creates or updates; returns the stored environment, or `null` on failure. */
  save: (environment: Environment) => Promise<StoredEnvironment | null>;
  /** Deletes; returns whether it succeeded. */
  remove: (id: string) => Promise<boolean>;
  /** Activates `id` or clears the active environment; returns whether it succeeded. */
  setActive: (id: string | null) => Promise<boolean>;
  /** Forgets the last error (e.g. once a dialog shows it on its fields). */
  clearError: () => void;
};

function toAppError(error: unknown): AppError {
  return error instanceof IpcError
    ? error.appError
    : { code: "internal", message: "Unexpected error." };
}

// Every failure keeps the previous list and records the error.
export const useEnvironmentsStore = create<EnvironmentsState>()((set) => {
  async function mutate<T>(run: () => Promise<T>, apply: (result: T) => void): Promise<boolean> {
    set({ saving: true, error: null });
    try {
      const result = await run();
      apply(result);
      set({ saving: false });
      return true;
    } catch (error: unknown) {
      set({ saving: false, error: toAppError(error) });
      return false;
    }
  }

  return {
    environments: [],
    status: "idle",
    saving: false,
    error: null,

    load: async () => {
      set({ status: "loading", error: null });
      try {
        const environments = await listEnvironments();
        set({ environments, status: "ready" });
      } catch (error: unknown) {
        set({ status: "error", error: toAppError(error) });
      }
    },

    save: async (environment) => {
      let stored: StoredEnvironment | null = null;
      await mutate(
        () => saveEnvironment(environment),
        (result) => {
          stored = result;
          set((state) => {
            const exists = state.environments.some((entry) => entry.id === result.id);
            return {
              environments: exists
                ? state.environments.map((entry) => (entry.id === result.id ? result : entry))
                : [...state.environments, result],
            };
          });
        },
      );
      return stored;
    },

    remove: (id) =>
      mutate(
        () => deleteEnvironment(id),
        () => {
          set((state) => ({
            environments: state.environments.filter((entry) => entry.id !== id),
          }));
        },
      ),

    setActive: (id) =>
      mutate(
        () => setActiveEnvironment(id),
        () => {
          set((state) => ({
            environments: state.environments.map((entry) => ({
              ...entry,
              isActive: entry.id === id,
            })),
          }));
        },
      ),

    clearError: () => {
      set({ error: null });
    },
  };
});

/** The active environment, or `null` when none is active. */
export function selectActiveEnvironment(state: EnvironmentsState): StoredEnvironment | null {
  return state.environments.find((entry) => entry.isActive) ?? null;
}

/** The `environmentId` that `http_execute` receives: the active id or `null`. */
export function selectActiveEnvironmentId(state: EnvironmentsState): string | null {
  return selectActiveEnvironment(state)?.id ?? null;
}
