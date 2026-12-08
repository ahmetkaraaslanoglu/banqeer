import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

import { DEFAULT_EDITOR_SHARE, useNavigationStore } from "./navigation";

const KEY_STEP = 0.05;

/** Request editor above, response below, with a draggable handle between. */
export function SplitPane({ top, bottom }: { top: ReactNode; bottom: ReactNode }) {
  const share = useNavigationStore((state) => state.editorShare);
  const setShare = useNavigationStore((state) => state.setEditorShare);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const shareAt = (clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.height === 0) return null;
    return (clientY - rect.top) / rect.height;
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const next = shareAt(event.clientY);
    if (next !== null) setShare(next);
  };
  const stopDragging = (event: PointerEvent<HTMLDivElement>) => {
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowUp") setShare(share - KEY_STEP);
    else if (event.key === "ArrowDown") setShare(share + KEY_STEP);
    else if (event.key === "Home" || event.key === "End") {
      setShare(event.key === "Home" ? 0 : 1);
    } else return;
    event.preventDefault();
  };

  return (
    <div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-col" style={{ flex: `${String(share)} 1 0` }}>
        {top}
      </div>
      <div
        role="separator"
        tabIndex={0}
        aria-label="Resize response"
        aria-orientation="horizontal"
        aria-valuemin={20}
        aria-valuemax={80}
        aria-valuenow={Math.round(share * 100)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stopDragging}
        onPointerCancel={stopDragging}
        onKeyDown={onKeyDown}
        onDoubleClick={() => {
          setShare(DEFAULT_EDITOR_SHARE);
        }}
        className="group relative z-10 -my-[3px] h-1.5 shrink-0 cursor-row-resize outline-none"
      >
        <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border transition-colors group-hover:h-0.5 group-hover:bg-ring group-focus-visible:h-0.5 group-focus-visible:bg-ring" />
      </div>
      <div className="flex min-h-0 flex-col" style={{ flex: `${String(1 - share)} 1 0` }}>
        {bottom}
      </div>
    </div>
  );
}
