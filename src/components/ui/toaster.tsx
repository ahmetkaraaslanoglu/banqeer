import { CircleAlert, CircleCheck, Info, X, type LucideIcon } from "lucide-react";
import { Toast } from "radix-ui";

import { TOAST_DURATION_MS, useToastStore, type ToastKind } from "@/lib/toast";
import { cn } from "@/lib/utils";

const ICONS: Record<ToastKind, LucideIcon> = {
  error: CircleAlert,
  success: CircleCheck,
  info: Info,
};

const ICON_COLOR: Record<ToastKind, string> = {
  error: "text-destructive",
  success: "text-emerald-500",
  info: "text-sky-500",
};

/** Notifications in the bottom right (`lib/toast.ts`). Mounted once. */
export function Toaster() {
  const toasts = useToastStore((state) => state.toasts);
  const dismiss = useToastStore((state) => state.dismiss);

  return (
    <Toast.Provider swipeDirection="right" duration={TOAST_DURATION_MS} label="Notification">
      {toasts.map((item) => {
        const Icon = ICONS[item.kind];
        return (
          <Toast.Root
            key={item.id}
            type={item.kind === "error" ? "foreground" : "background"}
            // Errors stay until closed.
            duration={
              item.kind === "error" || item.persistent
                ? Number.POSITIVE_INFINITY
                : TOAST_DURATION_MS
            }
            onOpenChange={(open) => {
              if (!open) dismiss(item.id);
            }}
            data-kind={item.kind}
            className={cn(
              "pointer-events-auto flex w-80 items-start gap-2.5 rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg",
              item.kind === "error" && "border-destructive/40",
              "data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=end]:translate-x-full",
            )}
          >
            <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", ICON_COLOR[item.kind])} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Toast.Title className="text-sm font-medium">{item.title}</Toast.Title>
              {item.detail && (
                <Toast.Description className="text-xs break-words text-muted-foreground select-text">
                  {item.detail}
                </Toast.Description>
              )}
              {item.action && (
                <Toast.Action
                  altText={item.action.label}
                  onClick={item.action.onClick}
                  className="mt-1.5 self-start rounded-md border px-2 py-1 text-xs font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {item.action.label}
                </Toast.Action>
              )}
            </div>
            <Toast.Close
              aria-label="Close"
              className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <X aria-hidden className="size-3.5" />
            </Toast.Close>
          </Toast.Root>
        );
      })}
      <Toast.Viewport className="fixed right-4 bottom-4 z-[100] flex max-w-[calc(100vw-2rem)] flex-col gap-2 outline-none" />
    </Toast.Provider>
  );
}
