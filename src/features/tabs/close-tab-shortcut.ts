import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";

import { isMac } from "@/lib/utils/shortcut";

/** Sent by the native macOS menu's "Close Tab" item (Cmd+W, `src-tauri/src/menu.rs`). */
export const CLOSE_TAB_EVENT = "menu://close-tab";

/**
 * Calls `onClose` for Cmd+W (macOS, through the native menu, which would
 * otherwise close the window) or Ctrl+W (Windows and Linux, from the
 * keyboard, as there is no native menu there).
 */
export function useCloseTabShortcut(onClose: () => void) {
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    listen(CLOSE_TAB_EVENT, () => {
      latest.current();
    }).then(
      (stop) => {
        if (disposed) stop();
        else unlisten = stop;
      },
      () => undefined,
    );

    const onKeyDown = (event: KeyboardEvent) => {
      if (isMac()) return;
      if (event.ctrlKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "w") {
        event.preventDefault();
        latest.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);
}
