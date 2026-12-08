import { create } from "zustand";

/** How a notification looks and how long it stays. */
export type ToastKind = "error" | "success" | "info";

export type ToastItem = {
  id: number;
  kind: ToastKind;
  title: string;
  detail: string | null;
};

/** Notifications shown at once; older ones are dropped first. */
export const MAX_TOASTS = 3;
/** Success and info notifications close after this long (errors stay). */
export const TOAST_DURATION_MS = 4000;

type ToastState = {
  toasts: ToastItem[];
  push: (kind: ToastKind, title: string, detail?: string | null) => number;
  dismiss: (id: number) => void;
};

let nextId = 1;

/** The notification queue (bottom right, `components/ui/toaster.tsx`). */
export const useToastStore = create<ToastState>()((set) => ({
  toasts: [],
  push: (kind, title, detail = null) => {
    const id = nextId++;
    set((state) => ({
      toasts: [...state.toasts, { id, kind, title, detail }].slice(-MAX_TOASTS),
    }));
    return id;
  },
  dismiss: (id) => {
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
  },
}));

/** Shows a notification; never put secret values in `title` or `detail`. */
export const toast = {
  error: (title: string, detail?: string | null) =>
    useToastStore.getState().push("error", title, detail),
  success: (title: string, detail?: string | null) =>
    useToastStore.getState().push("success", title, detail),
  info: (title: string, detail?: string | null) =>
    useToastStore.getState().push("info", title, detail),
};
