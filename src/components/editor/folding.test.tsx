import { foldedRanges } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { CodeEditor, type CodeEditorHandle } from "./code-editor";
import { summaryLabel } from "./folding";

const json = JSON.stringify(
  { users: [{ id: 1, tags: ["a", "b"] }, { id: 2 }], meta: { page: 1 } },
  null,
  2,
);
const html = "<html>\n  <body>\n    <div>\n      <p>Hi</p>\n    </div>\n  </body>\n</html>";

function viewOf(): EditorView {
  const view = EditorView.findFromDOM(screen.getByRole("textbox", { name: "Body" }));
  if (!view) throw new Error("no editor view");
  return view;
}

function folded(view: EditorView): string[] {
  const ranges: string[] = [];
  foldedRanges(view.state).between(0, view.state.doc.length, (from, to) => {
    ranges.push(view.state.sliceDoc(from, to).replace(/\s+/g, " ").trim());
  });
  return ranges;
}

// Visible fold arrows (the gutter also holds a hidden spacer marker).
function markers() {
  return [...document.querySelectorAll<HTMLElement>(".cm-foldGutter .cm-gutterElement")]
    .filter((element) => element.style.visibility !== "hidden")
    .map((element) => element.querySelector<HTMLElement>(".cm-fold-marker")?.dataset["state"])
    .filter((state) => state !== undefined);
}

describe("folding", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows fold arrows on foldable JSON lines only when enabled", () => {
    const { rerender } = render(<CodeEditor ariaLabel="Body" value={json} language="json" />);
    expect(markers()).toEqual([]);
    rerender(<CodeEditor ariaLabel="Body" value={json} language="json" folding />);
    expect(markers().length).toBeGreaterThan(0);
    expect(new Set(markers())).toEqual(new Set(["open"]));
    // A folded block shows the closed arrow.
    const view = viewOf();
    view.dispatch({ selection: { anchor: 0 } });
    document
      .querySelector<HTMLElement>(".cm-foldGutter .cm-gutterElement:not([style*='hidden'])")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(markers()).toContain("closed");
    expect(document.querySelector(".cm-fold-pill")?.textContent).toMatch(/^⋯ \d+ lines?$/);
  });

  it("labels a folded array with its items and an object with its lines", () => {
    const ref = createRef<CodeEditorHandle>();
    const text = JSON.stringify(
      { products: [{ id: 1, tags: ["a", "b"] }, { id: 2 }, 3, null], meta: { page: 1, size: 2 } },
      null,
      2,
    );
    render(<CodeEditor ref={ref} ariaLabel="Body" value={text} language="json" folding />);
    ref.current?.collapseAll();
    expect([...document.querySelectorAll(".cm-fold-pill")].map((pill) => pill.textContent)).toEqual(
      ["⋯ 4 items", "⋯ 2 lines"],
    );
  });

  it("labels a folded block with the lines it hides", () => {
    const ref = createRef<CodeEditorHandle>();
    const text = '[\n  {\n    "id": 1\n  },\n  {\n    "id": 2,\n    "ok": true\n  }\n]';
    render(<CodeEditor ref={ref} ariaLabel="Body" value={text} language="json" folding />);
    ref.current?.collapseAll();
    expect([...document.querySelectorAll(".cm-fold-pill")].map((pill) => pill.textContent)).toEqual(
      ["⋯ 1 line", "⋯ 2 lines"],
    );
  });

  it("collapses every item of a long array, beyond the visible part", () => {
    const ref = createRef<CodeEditorHandle>();
    const items = Array.from({ length: 300 }, (_, id) => ({ id, name: `item ${String(id)}` }));
    render(
      <CodeEditor
        ref={ref}
        ariaLabel="Body"
        value={JSON.stringify(items, null, 2)}
        language="json"
        folding
      />,
    );
    ref.current?.collapseAll();
    expect(folded(viewOf())).toHaveLength(300);
  });

  it("formats labels in singular, plural, and empty forms", () => {
    expect(summaryLabel({ unit: "item", count: 1 })).toBe("⋯ 1 item");
    expect(summaryLabel({ unit: "item", count: 30 })).toBe("⋯ 30 items");
    expect(summaryLabel({ unit: "line", count: 2 })).toBe("⋯ 2 lines");
    expect(summaryLabel({ unit: "item", count: 0 })).toBe("⋯");
  });

  it("does nothing for plain text", () => {
    render(<CodeEditor ariaLabel="Body" value={json} language="text" folding />);
    expect(markers()).toEqual([]);
  });

  it("collapses the blocks under the top level and expands them again (JSON)", () => {
    const ref = createRef<CodeEditorHandle>();
    render(<CodeEditor ref={ref} ariaLabel="Body" value={json} language="json" folding />);
    expect(ref.current?.collapseAll()).toBe(true);
    // `users` and `meta` fold; the root object stays open.
    expect(folded(viewOf())).toHaveLength(2);
    expect(folded(viewOf())[0]).toContain('"id": 1');
    expect(ref.current?.expandAll()).toBe(true);
    expect(folded(viewOf())).toEqual([]);
  });

  it("folds HTML elements under the root element", () => {
    const ref = createRef<CodeEditorHandle>();
    render(<CodeEditor ref={ref} ariaLabel="Body" value={html} language="html" folding />);
    ref.current?.collapseAll();
    expect(folded(viewOf())).toEqual(["<div> <p>Hi</p> </div> "].map((text) => text.trim()));
  });

  it("reports nothing to collapse in a flat document", () => {
    const ref = createRef<CodeEditorHandle>();
    render(<CodeEditor ref={ref} ariaLabel="Body" value='{"a":1}' language="json" folding />);
    expect(ref.current?.collapseAll()).toBe(false);
  });
});
