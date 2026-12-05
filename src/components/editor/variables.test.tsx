import { EditorView } from "@codemirror/view";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CodeEditor } from "./code-editor";
import { variableAt, variableTooltipDom, type VariableResolver } from "./variables";

const withLocal: VariableResolver = (name) =>
  name === "host"
    ? { status: "resolved", preview: "localhost" }
    : { status: "unresolved", preview: "Not defined in Local" };
const noEnvironment: VariableResolver = () => ({
  status: "noEnvironment",
  preview: "No active environment",
});

function marks() {
  return [...document.querySelectorAll<HTMLElement>(".cm-content [data-variable]")].map((node) => [
    node.textContent,
    node.dataset["variable"],
  ]);
}

function viewOf(): EditorView {
  const view = EditorView.findFromDOM(screen.getByRole("textbox", { name: "Body" }));
  if (!view) throw new Error("no editor view");
  return view;
}

describe("variable highlighting in CodeEditor", () => {
  afterEach(() => {
    cleanup();
  });

  it("decorates tokens by status", () => {
    render(
      <CodeEditor
        ariaLabel="Body"
        value={'{\n  "url": "{{host}}/a",\n  "id": "{{ id }}"\n}'}
        variables={withLocal}
      />,
    );
    expect(marks()).toEqual([
      ["{{host}}", "resolved"],
      ["{{ id }}", "unresolved"],
    ]);
  });

  it("re-colors when the resolver changes, without a new editor", () => {
    const { rerender } = render(
      <CodeEditor ariaLabel="Body" value="{{host}}" variables={withLocal} />,
    );
    const view = viewOf();
    rerender(<CodeEditor ariaLabel="Body" value="{{host}}" variables={noEnvironment} />);
    expect(viewOf()).toBe(view);
    expect(marks()).toEqual([["{{host}}", "noEnvironment"]]);
  });

  it("does not highlight without a resolver", () => {
    render(<CodeEditor ariaLabel="Body" value="{{host}}" />);
    expect(marks()).toEqual([]);
  });

  it("updates decorations as the text changes", () => {
    render(
      <CodeEditor ariaLabel="Body" value="" variables={withLocal} onChange={() => undefined} />,
    );
    viewOf().dispatch({ changes: { from: 0, insert: "x {{host}}" } });
    expect(marks()).toEqual([["{{host}}", "resolved"]]);
  });

  it("finds the variable under a position for the hover tooltip", () => {
    render(<CodeEditor ariaLabel="Body" value={"a\nb {{host}} c"} variables={withLocal} />);
    const view = viewOf();
    expect(variableAt(view, 6)).toEqual({ name: "host", from: 4, to: 12 });
    expect(variableAt(view, 1)).toBeNull();
    expect(variableAt(view, 13)).toBeNull();
  });
});

describe("variableTooltipDom", () => {
  it("shows the reference and the preview", () => {
    const dom = variableTooltipDom("token", { status: "resolved", preview: "••••••" });
    expect(dom.textContent).toBe("{{token}}••••••");
    const missing = variableTooltipDom("x", {
      status: "unresolved",
      preview: "Not defined in Local",
    });
    expect(missing.textContent).toBe("{{x}}Not defined in Local");
    const inherited = variableTooltipDom("baseUrl", {
      status: "resolved",
      preview: "https://buca.test",
      source: "from Buca",
    });
    expect(inherited.textContent).toBe("{{baseUrl}}https://buca.testfrom Buca");
  });
});
