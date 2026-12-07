import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";

/** Pixels the pointer moves with the button held before a drag starts. */
export const DRAG_THRESHOLD_PX = 4;

export type Point = { x: number; y: number };

type Options<T> = {
  /** While dragging, for each pointer move (find the target, show the indicator). */
  onMove: (payload: T, point: Point) => void;
  /** The button was released while dragging. */
  onDrop: (payload: T, point: Point) => void;
  /** Escape, a lost pointer, or the end of any drag (after `onDrop`). */
  onEnd?: () => void;
};

export type ActiveDrag<T> = { payload: T; point: Point };

/**
 * Our own pointer-based drag (no HTML5 drag and drop: Tauri's file drop
 * handler blocks it on Windows). A press that moves less than
 * `DRAG_THRESHOLD_PX` stays a click; after a drag the click that follows the
 * release is swallowed, so rows do not also open.
 */
export function usePointerDrag<T>({ onMove, onDrop, onEnd }: Options<T>) {
  const [active, setActive] = useState<ActiveDrag<T> | null>(null);
  const latest = useRef({ onMove, onDrop, onEnd });
  useEffect(() => {
    latest.current = { onMove, onDrop, onEnd };
  });
  const cleanup = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      cleanup.current?.();
    },
    [],
  );

  const start = useCallback((payload: T, event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    cleanup.current?.();
    const origin = { x: event.clientX, y: event.clientY };
    let dragging = false;

    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      cleanup.current = null;
      if (dragging) {
        setActive(null);
        latest.current.onEnd?.();
      }
    };

    const move = (moveEvent: globalThis.PointerEvent) => {
      const point = { x: moveEvent.clientX, y: moveEvent.clientY };
      if (!dragging) {
        if (Math.hypot(point.x - origin.x, point.y - origin.y) < DRAG_THRESHOLD_PX) return;
        dragging = true;
      }
      moveEvent.preventDefault();
      setActive({ payload, point });
      latest.current.onMove(payload, point);
    };

    const up = (upEvent: globalThis.PointerEvent) => {
      if (dragging) {
        latest.current.onDrop(payload, { x: upEvent.clientX, y: upEvent.clientY });
        // The click that follows this release must not open or toggle a row.
        // It comes in the same task as the release, so a timer removes the
        // guard when no click follows (released over another element).
        const swallow = (clickEvent: MouseEvent) => {
          clickEvent.stopPropagation();
          clickEvent.preventDefault();
        };
        window.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => {
          window.removeEventListener("click", swallow, { capture: true });
        }, 0);
      }
      stop();
    };

    const cancel = () => {
      stop();
    };

    const key = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === "Escape" && dragging) {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        stop();
      }
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
    cleanup.current = stop;
  }, []);

  return { active, start };
}
