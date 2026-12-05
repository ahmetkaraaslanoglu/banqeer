import {
  codeFolding,
  forceParsing,
  foldable,
  foldEffect,
  foldGutter,
  foldKeymap,
  syntaxTree,
  unfoldAll,
} from "@codemirror/language";
import type { EditorState, Extension, StateEffect } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";

/**
 * Code folding: a gutter arrow on every foldable line (JSON `{}` / `[]`,
 * HTML and XML elements, from the language packages' fold info), a `…`
 * placeholder, and the standard fold keys (Cmd+Alt+[ / ] on macOS).
 */

const SVG = "http://www.w3.org/2000/svg";

/** A 14 px chevron (lucide's `chevron-down` path); rotated when folded. */
function chevron(): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2.25");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", "m6 9 6 6 6-6");
  svg.append(path);
  return svg;
}

function marker(open: boolean): HTMLElement {
  const span = document.createElement("span");
  span.className = open ? "cm-fold-marker cm-fold-open" : "cm-fold-marker cm-fold-closed";
  span.dataset["state"] = open ? "open" : "closed";
  span.append(chevron());
  return span;
}

/** What a folded block's label counts: array items, or hidden lines. */
type FoldSummary = { unit: "item" | "line"; count: number };

/** Tokens inside a JSON array that are not items. */
const NOT_ITEMS = new Set(["[", "]", ",", "⚠", "LineComment", "BlockComment"]);

/**
 * A JSON array counts its items (`[ ⋯ 30 items ]`); everything else (objects,
 * HTML and XML elements) counts the whole lines between its opening and
 * closing line (`{ ⋯ 5 lines }`).
 */
function summarize(state: EditorState, range: { from: number; to: number }): FoldSummary {
  const node = syntaxTree(state).resolveInner(range.from, -1).parent;
  if (node?.name === "Array" && state.sliceDoc(node.from, node.from + 1) === "[") {
    let count = 0;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (!NOT_ITEMS.has(child.name)) count += 1;
    }
    return { unit: "item", count };
  }
  const lines = state.doc.lineAt(range.to).number - state.doc.lineAt(range.from).number - 1;
  return { unit: "line", count: Math.max(lines, 0) };
}

/** The pill text, e.g. "⋯ 30 items", "⋯ 1 line", or "⋯" when there is nothing to count. */
export function summaryLabel({ unit, count }: FoldSummary): string {
  if (count === 0) return "⋯";
  return `⋯ ${String(count)} ${unit}${count === 1 ? "" : "s"}`;
}

function placeholder(onclick: (event: Event) => void, summary: FoldSummary): HTMLElement {
  const element = document.createElement("span");
  element.className = "cm-fold-pill";
  const label = summaryLabel(summary);
  element.setAttribute("aria-label", `Folded: ${label}`);
  element.textContent = label;
  element.onclick = onclick;
  return element;
}

const theme = EditorView.baseTheme({
  ".cm-foldGutter .cm-gutterElement": {
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "18px",
    padding: "0",
  },
  ".cm-fold-marker": {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "16px",
    height: "16px",
    borderRadius: "4px",
    color: "var(--muted-foreground)",
    transition: "opacity 120ms, background-color 120ms, color 120ms",
  },
  ".cm-fold-marker:hover": {
    color: "var(--foreground)",
    backgroundColor: "color-mix(in oklch, var(--muted) 80%, transparent)",
  },
  ".cm-fold-closed svg": { transform: "rotate(-90deg)" },
  ".cm-fold-closed": { color: "var(--foreground)" },
  // Open arrows stay visible but quiet; closed ones stand out.
  ".cm-fold-open": { opacity: "0.45" },
  ".cm-gutters:hover .cm-fold-open": { opacity: "0.9" },
  ".cm-fold-pill": {
    display: "inline-block",
    margin: "0 4px",
    padding: "0 6px",
    borderRadius: "999px",
    fontFamily: "var(--font-sans)",
    fontSize: "10.5px",
    lineHeight: "16px",
    verticalAlign: "1px",
    cursor: "pointer",
    color: "var(--muted-foreground)",
    backgroundColor: "color-mix(in oklch, var(--muted) 85%, transparent)",
    border: "1px solid var(--border)",
  },
  ".cm-fold-pill:hover": { color: "var(--foreground)", borderColor: "var(--ring)" },
});

export function folding(): Extension {
  return [
    codeFolding({
      preparePlaceholder: summarize,
      placeholderDOM: (_view, onclick, prepared: FoldSummary) => placeholder(onclick, prepared),
    }),
    foldGutter({ markerDOM: marker }),
    keymap.of(foldKeymap),
    theme,
  ];
}

/**
 * Folds the children of each top-level block (the root object or array, or
 * the root element), so one level stays visible: `[ {…}, {…} ]`.
 */
export function foldChildren(view: EditorView): boolean {
  // Parse the whole document first (bounded, for large bodies). Folding
  // reads the tree stored in the state, which only covers the visible part
  // until the parse is dispatched, so read the state afterwards.
  forceParsing(view, view.state.doc.length, 1000);
  const { state } = view;
  const effects: StateEffect<unknown>[] = [];
  let root: { from: number; to: number } | null = null;
  let skipUntil = -1;
  for (let number = 1; number <= state.doc.lines; number += 1) {
    const line = state.doc.line(number);
    const range = foldable(state, line.from, line.to);
    if (!range) continue;
    if (root === null || range.from >= root.to) {
      root = range;
      continue;
    }
    if (range.from < skipUntil) continue;
    effects.push(foldEffect.of(range));
    skipUntil = range.to;
  }
  if (effects.length === 0) return false;
  view.dispatch({ effects });
  return true;
}

/** Opens every folded block. */
export function unfoldEverything(view: EditorView): boolean {
  return unfoldAll(view);
}
