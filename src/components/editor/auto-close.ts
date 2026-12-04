import { EditorSelection, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";

/**
 * Bracket and quote pairing for code editors (a small stand-in for
 * `@codemirror/autocomplete`'s `closeBrackets`, which is not a dependency):
 * - typing an opening `{`, `[`, `(`, or `"` inserts the pair with the
 *   cursor between (or wraps a selection);
 * - typing a closing character right before the same character moves over
 *   it;
 * - Backspace between an empty pair removes both.
 * Enter between brackets is handled by `insertNewlineAndIndent`.
 */
const PAIRS: Record<string, string> = { "{": "}", "[": "]", "(": ")", '"': '"' };
const CLOSERS = new Set(Object.values(PAIRS));

function handleInput(view: EditorView, from: number, to: number, text: string): boolean {
  if (view.state.readOnly || view.composing) return false;
  const { state } = view;
  const next = state.doc.sliceString(to, to + 1);

  // Step over a closing character that is already there.
  if (CLOSERS.has(text) && from === to && next === text) {
    view.dispatch({ selection: { anchor: to + 1 }, scrollIntoView: true, userEvent: "input" });
    return true;
  }

  const close = PAIRS[text];
  if (close === undefined) return false;
  if (from === to) {
    // A quote only pairs where it starts a string, not after a word.
    const before = state.doc.sliceString(from - 1, from);
    if (text === '"' && /[\w"]/.test(before)) return false;
    // Do not pair right before a word character.
    if (/\w/.test(next)) return false;
  }

  const transaction = state.changeByRange((range) => {
    if (range.empty) {
      return {
        changes: { from: range.from, insert: text + close },
        range: EditorSelection.cursor(range.from + 1),
      };
    }
    return {
      changes: [
        { from: range.from, insert: text },
        { from: range.to, insert: close },
      ],
      range: EditorSelection.range(range.from + 1, range.to + 1),
    };
  });
  view.dispatch(state.update(transaction, { scrollIntoView: true, userEvent: "input" }));
  return true;
}

function deletePair(view: EditorView): boolean {
  const { state } = view;
  const range = state.selection.main;
  if (state.readOnly || !range.empty || state.selection.ranges.length > 1) return false;
  const before = state.doc.sliceString(range.from - 1, range.from);
  const after = state.doc.sliceString(range.from, range.from + 1);
  if (PAIRS[before] === undefined || PAIRS[before] !== after) return false;
  view.dispatch({
    changes: { from: range.from - 1, to: range.from + 1 },
    userEvent: "delete.backward",
  });
  return true;
}

export function autoClosePairs(): Extension {
  return [
    EditorView.inputHandler.of(handleInput),
    Prec.high(keymap.of([{ key: "Backspace", run: deletePair }])),
  ];
}
