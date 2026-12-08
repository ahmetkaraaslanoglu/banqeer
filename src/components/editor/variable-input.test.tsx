import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { VariableInput } from "./variable-input";
import { VariablesContext, type VariableResolver } from "./variables";

const resolve: VariableResolver = (name) =>
  name === "baseUrl"
    ? { status: "resolved", preview: "https://httpbin.org" }
    : name === "token"
      ? { status: "resolved", preview: "••••••" }
      : name === "clientId"
        ? { status: "resolved", preview: "c1", source: "from Buca" }
        : { status: "unresolved", preview: "Not defined in Local" };

function Field({ initial, type }: { initial: string; type?: "text" | "password" }) {
  const [value, setValue] = useState(initial);
  return (
    <VariableInput
      aria-label="URL"
      type={type}
      value={value}
      onChange={(event) => {
        setValue(event.target.value);
      }}
    />
  );
}

function renderField(initial: string, type?: "text" | "password") {
  return render(
    <VariablesContext.Provider value={resolve}>
      <Field initial={initial} type={type} />
    </VariablesContext.Provider>,
  );
}

function tokens(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>("[data-variable]")].map((node) => [
    node.textContent,
    node.dataset["variable"],
  ]);
}

describe("VariableInput", () => {
  afterEach(() => {
    cleanup();
  });

  it("colors tokens by status and keeps the plain text in between", () => {
    const { container } = renderField("{{baseUrl}}/users/{{id}}");
    expect(tokens(container)).toEqual([
      ["{{baseUrl}}", "resolved"],
      ["{{id}}", "unresolved"],
    ]);
    expect(screen.getByTestId("variable-mirror").textContent).toBe("{{baseUrl}}/users/{{id}}");
    expect(screen.getByRole("textbox", { name: "URL" }).className).toContain("text-transparent");
  });

  it("renders a plain input without variables", () => {
    const { container } = renderField("https://example.com/{{");
    expect(screen.queryByTestId("variable-mirror")).toBeNull();
    expect(tokens(container)).toEqual([]);
    expect(screen.getByRole("textbox", { name: "URL" }).className).not.toContain(
      "text-transparent",
    );
  });

  it("does not highlight without a resolver", () => {
    render(<VariableInput aria-label="URL" value="{{baseUrl}}" readOnly />);
    expect(screen.queryByTestId("variable-mirror")).toBeNull();
  });

  it("never mirrors a password field", () => {
    renderField("{{token}}", "password");
    expect(screen.queryByTestId("variable-mirror")).toBeNull();
  });

  it("keeps updating the value while typing, and the same input keeps focus", async () => {
    const { container } = renderField("");
    const input = screen.getByRole("textbox", { name: "URL" });
    await userEvent.type(input, "{{{{baseUrl}}/a");
    expect((input as HTMLInputElement).value).toBe("{{baseUrl}}/a");
    expect(screen.getByRole("textbox", { name: "URL" })).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(tokens(container)).toEqual([["{{baseUrl}}", "resolved"]]);
  });

  it("shows the preview on hover, masked for secrets", async () => {
    const { container } = renderField("{{token}}");
    await userEvent.hover(container.querySelector("[data-variable]") as HTMLElement);
    expect((await screen.findByRole("tooltip")).textContent).toBe("{{token}}••••••");
  });

  it("explains an undefined variable on hover", async () => {
    const { container } = renderField("{{missing}}");
    await userEvent.hover(container.querySelector("[data-variable]") as HTMLElement);
    expect((await screen.findByRole("tooltip")).textContent).toBe(
      "{{missing}}Not defined in Local",
    );
  });

  it("puts the caret at the nearest token edge on mousedown", () => {
    const { container } = renderField("ab{{baseUrl}}cd");
    const token = container.querySelector<HTMLElement>("[data-variable]") as HTMLElement;
    vi.spyOn(token, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 0, 80, 20));
    const input = screen.getByRole("textbox", { name: "URL" }) as HTMLInputElement;

    fireEvent.mouseDown(token, { clientX: 110 });
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(2);

    fireEvent.mouseDown(token, { clientX: 170 });
    expect(input.selectionStart).toBe(13);
  });

  it("shows where an inherited value comes from", async () => {
    const { container } = renderField("{{clientId}}");
    await userEvent.hover(container.querySelector("[data-variable]") as HTMLElement);
    expect((await screen.findByRole("tooltip")).textContent).toBe("{{clientId}}c1from Buca");
  });
});
