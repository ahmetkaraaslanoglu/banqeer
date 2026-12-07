import { EditorView } from "@codemirror/view";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CodeEditor } from "./code-editor";

function viewOf(element: HTMLElement): EditorView {
  const view = EditorView.findFromDOM(element);
  if (!view) throw new Error("no editor view");
  return view;
}

describe("CodeEditor", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows the value and reports edits", () => {
    const onChange = vi.fn();
    render(<CodeEditor value='{"a":1}' language="json" ariaLabel="Body" onChange={onChange} />);
    const content = screen.getByRole("textbox", { name: "Body" });
    expect(content.textContent).toBe('{"a":1}');

    viewOf(content).dispatch({ changes: { from: 7, insert: " " } });
    expect(onChange).toHaveBeenCalledWith('{"a":1} ');
  });

  it("takes a new value from outside without reporting it back", () => {
    const onChange = vi.fn();
    const { rerender } = render(<CodeEditor value="one" ariaLabel="Body" onChange={onChange} />);
    rerender(<CodeEditor value="two" language="xml" ariaLabel="Body" onChange={onChange} />);
    expect(screen.getByRole("textbox", { name: "Body" }).textContent).toBe("two");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps the editor (and cursor) when the value matches its text", () => {
    const { rerender } = render(<CodeEditor value="abc" ariaLabel="Body" />);
    const content = screen.getByRole("textbox", { name: "Body" });
    const view = viewOf(content);
    view.dispatch({ selection: { anchor: 1 } });
    rerender(<CodeEditor value="abc" ariaLabel="Body" />);
    expect(viewOf(screen.getByRole("textbox", { name: "Body" }))).toBe(view);
    expect(view.state.selection.main.head).toBe(1);
  });

  it("can be read-only", () => {
    render(<CodeEditor value="x" ariaLabel="Response" readOnly />);
    const view = viewOf(screen.getByRole("textbox", { name: "Response" }));
    expect(view.state.readOnly).toBe(true);
  });

  it("follows the editor settings without rebuilding the editor", () => {
    const base = { fontSize: 12, tabSize: 2, wordWrap: false, autoCloseBrackets: true } as const;
    const { rerender } = render(
      <CodeEditor value="{}" language="json" ariaLabel="Body" settings={base} />,
    );
    const view = viewOf(screen.getByRole("textbox", { name: "Body" }));
    expect(view.state.tabSize).toBe(2);
    expect(view.contentDOM.classList.contains("cm-lineWrapping")).toBe(false);

    rerender(
      <CodeEditor
        value="{}"
        language="json"
        ariaLabel="Body"
        settings={{ fontSize: 16, tabSize: 4, wordWrap: true, autoCloseBrackets: false }}
      />,
    );
    expect(viewOf(screen.getByRole("textbox", { name: "Body" }))).toBe(view);
    expect(view.state.tabSize).toBe(4);
    expect(view.contentDOM.classList.contains("cm-lineWrapping")).toBe(true);
    expect(getComputedStyle(view.dom).fontSize).toBe("16px");
  });
});
