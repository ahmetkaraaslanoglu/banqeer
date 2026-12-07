import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import type { Point } from "./use-pointer-drag";

/** The label that follows the pointer while dragging. */
export function DragPreview({ point, children }: { point: Point | null; children: ReactNode }) {
  if (!point) return null;
  return createPortal(
    <div
      aria-hidden
      data-testid="drag-preview"
      style={{ left: point.x + 12, top: point.y + 8 }}
      className="pointer-events-none fixed z-[100] flex max-w-64 items-center gap-1.5 truncate rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-lg"
    >
      {children}
    </div>,
    document.body,
  );
}
