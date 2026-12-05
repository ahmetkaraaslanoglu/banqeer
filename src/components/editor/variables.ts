import { RangeSetBuilder, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  hoverTooltip,
  ViewPlugin,
  type DecorationSet,
  type Tooltip,
  type ViewUpdate,
} from "@codemirror/view";
import { createContext, useContext } from "react";

import { tokenize } from "@/lib/variables/tokenize";

/**
 * `{{variable}}` highlighting shared by single-line fields and CodeMirror.
 * Display only (ADR-0007): what is sent is resolved in Rust.
 */

export type VariableStatus = "resolved" | "unresolved" | "noEnvironment";

/**
 * What a field shows for one variable; `preview` never holds a secret value.
 * `source` says where an inherited value comes from (e.g. "from Buca").
 */
export type VariableInfo = { status: VariableStatus; preview: string; source?: string | null };

export type VariableResolver = (name: string) => VariableInfo;

/** The resolver for the fields of the active request; `null` turns highlighting off. */
export const VariablesContext = createContext<VariableResolver | null>(null);

export function useVariables(): VariableResolver | null {
  return useContext(VariablesContext);
}

/** Text classes for a highlighted `{{name}}` in a single-line field. */
export const VARIABLE_CLASS: Record<VariableStatus, string> = {
  resolved: "text-sky-600 dark:text-sky-400",
  unresolved: "text-amber-600 dark:text-amber-400",
  noEnvironment: "text-amber-600 dark:text-amber-400",
};

function mark(status: VariableStatus): Decoration {
  return Decoration.mark({
    class: `cm-variable ${VARIABLE_CLASS[status]}`,
    attributes: { "data-variable": status },
  });
}

const marks: Record<VariableStatus, Decoration> = {
  resolved: mark("resolved"),
  unresolved: mark("unresolved"),
  noEnvironment: mark("noEnvironment"),
};

function buildDecorations(view: EditorView, resolve: VariableResolver): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const { doc } = view.state;
  let done = 0;
  for (const range of view.visibleRanges) {
    // Whole lines, so a token at a range edge is not cut.
    const from = Math.max(doc.lineAt(range.from).from, done);
    const to = doc.lineAt(range.to).to;
    if (from >= to) continue;
    for (const token of tokenize(doc.sliceString(from, to))) {
      if (token.kind !== "variable") continue;
      builder.add(from + token.start, from + token.end, marks[resolve(token.name).status]);
    }
    done = to;
  }
  return builder.finish();
}

/** The variable at `pos` in `view`, with its document offsets. */
export function variableAt(
  view: EditorView,
  pos: number,
): { name: string; from: number; to: number } | null {
  const line = view.state.doc.lineAt(pos);
  for (const token of tokenize(line.text)) {
    if (token.kind !== "variable") continue;
    const from = line.from + token.start;
    const to = line.from + token.end;
    if (pos >= from && pos <= to) return { name: token.name, from, to };
  }
  return null;
}

/** The hover card for `name`: the reference, then the preview text. */
export function variableTooltipDom(name: string, info: VariableInfo): HTMLElement {
  const dom = document.createElement("div");
  dom.className = "cm-variable-tooltip";
  const title = document.createElement("div");
  title.className = "cm-variable-tooltip-name";
  title.textContent = `{{${name}}}`;
  const preview = document.createElement("div");
  preview.className =
    info.status === "resolved"
      ? "cm-variable-tooltip-preview"
      : `cm-variable-tooltip-note ${VARIABLE_CLASS[info.status]}`;
  preview.textContent = info.preview;
  dom.append(title, preview);
  if (info.source) {
    const source = document.createElement("div");
    source.className = "cm-variable-tooltip-source";
    source.textContent = info.source;
    dom.append(source);
  }
  return dom;
}

const theme = EditorView.baseTheme({
  ".cm-tooltip.cm-tooltip-hover": {
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    border: "1px solid var(--border)",
    borderRadius: "6px",
  },
  ".cm-variable-tooltip": {
    padding: "4px 8px",
    fontSize: "11px",
    maxWidth: "320px",
    fontFamily: "var(--font-sans)",
  },
  ".cm-variable-tooltip-name": { fontFamily: "var(--font-mono)", fontWeight: "600" },
  ".cm-variable-tooltip-preview": {
    fontFamily: "var(--font-mono)",
    wordBreak: "break-all",
    color: "var(--muted-foreground)",
  },
  ".cm-variable-tooltip-note": { fontFamily: "var(--font-sans)" },
  ".cm-variable-tooltip-source": {
    fontFamily: "var(--font-sans)",
    color: "var(--muted-foreground)",
  },
});

/** Colors `{{name}}` tokens by `resolve` and shows a hover preview. */
export function variableHighlighting(resolve: VariableResolver): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildDecorations(view, resolve);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildDecorations(update.view, resolve);
        }
      }
    },
    { decorations: (value) => value.decorations },
  );

  const tooltip = hoverTooltip((view, pos): Tooltip | null => {
    const found = variableAt(view, pos);
    if (!found) return null;
    return {
      pos: found.from,
      end: found.to,
      above: true,
      create: () => ({ dom: variableTooltipDom(found.name, resolve(found.name)) }),
    };
  });

  return [plugin, tooltip, theme];
}
