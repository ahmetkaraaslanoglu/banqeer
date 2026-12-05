import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { html } from "@codemirror/lang-html";
import { json } from "@codemirror/lang-json";
import { xml } from "@codemirror/lang-xml";
import {
  bracketMatching,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { Annotation, Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as placeholderExtension,
} from "@codemirror/view";

import { cn } from "@/lib/utils";

import { autoClosePairs } from "./auto-close";
import { foldChildren, folding as foldingExtension, unfoldEverything } from "./folding";
import { themedHighlightStyle } from "./highlight";
import { variableHighlighting, type VariableResolver } from "./variables";

export type CodeLanguage = "json" | "xml" | "html" | "text";

type CodeEditorProps = {
  value: string;
  onChange?: (value: string) => void;
  language?: CodeLanguage;
  ariaLabel: string;
  readOnly?: boolean;
  placeholder?: string;
  className?: string;
  /** Highlights `{{name}}` tokens with hover previews (request editors only). */
  variables?: VariableResolver | null;
  /** Fold arrows for JSON, HTML, and XML blocks (no effect on plain text). */
  folding?: boolean;
  ref?: Ref<CodeEditorHandle>;
};

/** Imperative actions for toolbars outside the editor. */
export type CodeEditorHandle = {
  /** Folds the blocks under the top level; returns whether anything folded. */
  collapseAll: () => boolean;
  /** Opens every folded block. */
  expandAll: () => boolean;
};

function foldingFor(enabled: boolean, language: CodeLanguage): Extension {
  return enabled && language !== "text" ? foldingExtension() : [];
}

function languageExtension(language: CodeLanguage): Extension {
  switch (language) {
    case "json":
      return [json(), autoClosePairs()];
    case "xml":
      return xml();
    case "html":
      return html();
    case "text":
      return [];
  }
}

/** Marks changes that came from the `value` prop (not reported back). */
const fromProp = Annotation.define<boolean>();

/** Colors come from the app's CSS variables, so both themes work. */
const editorTheme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "12px",
    color: "var(--foreground)",
    backgroundColor: "transparent",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.6" },
  ".cm-content": { padding: "6px 0" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--foreground)" },
  ".cm-gutters": {
    backgroundColor: "transparent",
    color: "var(--muted-foreground)",
    border: "none",
    opacity: "0.6",
  },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 8px 0 10px", minWidth: "28px" },
  ".cm-activeLine, .cm-activeLineGutter": {
    backgroundColor: "color-mix(in oklch, var(--muted) 60%, transparent)",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection":
    { backgroundColor: "color-mix(in oklch, var(--ring) 35%, transparent)" },
  ".cm-matchingBracket": {
    backgroundColor: "color-mix(in oklch, var(--ring) 30%, transparent)",
    outline: "none",
  },
  ".cm-placeholder": { color: "var(--muted-foreground)", fontFamily: "var(--font-sans)" },
});

/**
 * Shared CodeMirror 6 editor. Controlled: a new `value` replaces the text
 * only when it differs from what the editor holds, so typing keeps the
 * cursor.
 */
export function CodeEditor({
  value,
  onChange,
  language = "text",
  ariaLabel,
  readOnly = false,
  placeholder,
  className,
  variables = null,
  folding = false,
  ref,
}: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const languageSlot = useRef(new Compartment());
  const readOnlySlot = useRef(new Compartment());
  const variablesSlot = useRef(new Compartment());
  const foldingSlot = useRef(new Compartment());

  useImperativeHandle(
    ref,
    () => ({
      collapseAll: () => (viewRef.current ? foldChildren(viewRef.current) : false),
      expandAll: () => (viewRef.current ? unfoldEverything(viewRef.current) : false),
    }),
    [],
  );

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // The view is created once; later prop changes are dispatched below.
  /* eslint-disable react-hooks/exhaustive-deps */
  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) return;

    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          history(),
          // Our own cursor and selection: WebKit's native caret is drawn
          // twice after tab characters.
          drawSelection(),
          EditorState.tabSize.of(2),
          indentUnit.of("  "),
          indentOnInput(),
          bracketMatching(),
          syntaxHighlighting(themedHighlightStyle),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          languageSlot.current.of(languageExtension(language)),
          readOnlySlot.current.of(EditorState.readOnly.of(readOnly)),
          variablesSlot.current.of(variables ? variableHighlighting(variables) : []),
          foldingSlot.current.of(foldingFor(folding, language)),
          placeholder ? placeholderExtension(placeholder) : [],
          EditorView.contentAttributes.of({ "aria-label": ariaLabel }),
          EditorView.updateListener.of((update) => {
            const external = update.transactions.some((tr) => tr.annotation(fromProp));
            if (update.docChanged && !external) onChangeRef.current?.(update.state.doc.toString());
          }),
          editorTheme,
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [ariaLabel, placeholder]);
  /* eslint-enable react-hooks/exhaustive-deps */

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
        annotations: fromProp.of(true),
      });
    }
  }, [value]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: languageSlot.current.reconfigure(languageExtension(language)),
    });
  }, [language]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: readOnlySlot.current.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: foldingSlot.current.reconfigure(foldingFor(folding, language)),
    });
  }, [folding, language]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: variablesSlot.current.reconfigure(variables ? variableHighlighting(variables) : []),
    });
  }, [variables]);

  return <div ref={hostRef} className={cn("min-h-0 overflow-hidden", className)} />;
}
