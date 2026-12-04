import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";

import { autoClosePairs } from "./auto-close";

let view: EditorView | null = null;

function editor(doc: string, cursor = doc.length): EditorView {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc, selection: { anchor: cursor }, extensions: autoClosePairs() }),
  });
  return view;
}

/** Runs the input handlers the way typing does; inserts plainly if none handles it. */
function type(target: EditorView, text: string) {
  const { from, to } = target.state.selection.main;
  const handled = target.state
    .facet(EditorView.inputHandler)
    .some((handler) => handler(target, from, to, text, () => target.state.update({})));
  if (!handled) {
    target.dispatch({
      changes: { from, to, insert: text },
      selection: { anchor: from + text.length },
    });
  }
}

const state = (target: EditorView) => ({
  doc: target.state.doc.toString(),
  cursor: target.state.selection.main.head,
});

describe("autoClosePairs", () => {
  afterEach(() => {
    view?.destroy();
    view = null;
  });

  it("pairs quotes and brackets with the cursor between", () => {
    const target = editor("");
    type(target, "{");
    type(target, '"');
    expect(state(target)).toEqual({ doc: '{""}', cursor: 2 });
    type(target, "a");
    type(target, '"');
    expect(state(target)).toEqual({ doc: '{"a"}', cursor: 4 });
    type(target, "}");
    expect(state(target)).toEqual({ doc: '{"a"}', cursor: 5 });
  });

  it("does not pair a quote after a word or before a word", () => {
    const target = editor("ab");
    type(target, '"');
    expect(state(target).doc).toBe('ab"');

    const before = editor("x", 0);
    type(before, "[");
    expect(state(before).doc).toBe("[x");
  });

  it("wraps a selection", () => {
    const target = editor("abc");
    target.dispatch({ selection: { anchor: 0, head: 3 } });
    type(target, '"');
    expect(target.state.doc.toString()).toBe('"abc"');
  });
});
