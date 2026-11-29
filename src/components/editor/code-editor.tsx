import { useEffect, useRef } from "react";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";

import { cn } from "@/lib/utils";

type CodeEditorProps = {
  initialValue?: string;
  ariaLabel: string;
  className?: string;
};

/** Shared CodeMirror 6 wrapper. Language support is added by later tasks. */
export function CodeEditor({ initialValue = "", ariaLabel, className }: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) return;

    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: initialValue,
        extensions: [
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.contentAttributes.of({ "aria-label": ariaLabel }),
          EditorView.theme({ "&": { height: "100%" } }),
        ],
      }),
    });
    return () => {
      view.destroy();
    };
  }, [initialValue, ariaLabel]);

  return <div ref={hostRef} className={cn("min-h-0", className)} />;
}
