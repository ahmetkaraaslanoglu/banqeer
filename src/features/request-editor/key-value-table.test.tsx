import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { KeyValue } from "@/lib/ipc/schemas/request";

import { KeyValueTable } from "./key-value-table";

import { VariablesContext, type VariableResolver } from "@/components/editor/variables";

const resolveVariable: VariableResolver = (name) =>
  name === "baseUrl"
    ? { status: "resolved", preview: "https://httpbin.org" }
    : { status: "unresolved", preview: "Not defined in Local" };

function highlighted(container: ParentNode) {
  return [...container.querySelectorAll<HTMLElement>("[data-variable]")].map((node) => [
    node.textContent,
    node.dataset["variable"],
  ]);
}

let latest: KeyValue[] = [];

function Harness({ initial, notes }: { initial: KeyValue[]; notes?: Record<number, string> }) {
  const [rows, setRows] = useState(initial);
  return (
    <KeyValueTable
      rows={rows}
      label="Param"
      notes={notes}
      onChange={(next) => {
        latest = next;
        setRows(next);
      }}
    />
  );
}

describe("KeyValueTable", () => {
  afterEach(() => {
    cleanup();
    latest = [];
  });

  it("adds a row from the trailing row and keeps focus", async () => {
    render(<Harness initial={[]} />);
    const key = screen.getByRole("textbox", { name: "New param key" });
    await userEvent.type(key, "page");
    expect(latest).toEqual([{ key: "page", value: "", enabled: true }]);
    const added = screen.getByRole("textbox", { name: "Param 1 key" });
    expect(document.activeElement).toBe(added);
    expect(screen.getByRole("textbox", { name: "New param key" })).toBeDefined();

    await userEvent.type(screen.getByRole("textbox", { name: "New param value" }), "2");
    expect(latest).toEqual([
      { key: "page", value: "", enabled: true },
      { key: "", value: "2", enabled: true },
    ]);
  });

  it("edits, toggles, and removes rows", async () => {
    render(
      <Harness
        initial={[
          { key: "a", value: "1", enabled: true },
          { key: "b", value: "2", enabled: true },
        ]}
      />,
    );
    await userEvent.type(screen.getByRole("textbox", { name: "Param 1 value" }), "0");
    expect(latest[0]).toEqual({ key: "a", value: "10", enabled: true });

    const toggle = screen.getByRole("checkbox", { name: "Enable Param 2" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(toggle);
    expect(latest[1]?.enabled).toBe(false);
    expect(toggle.getAttribute("aria-checked")).toBe("false");

    await userEvent.click(screen.getByRole("button", { name: "Remove Param 1" }));
    expect(latest).toEqual([{ key: "b", value: "2", enabled: false }]);
  });

  it("shows notes under a row", () => {
    render(
      <Harness initial={[{ key: "a", value: "", enabled: true }]} notes={{ 0: "Replaced" }} />,
    );
    expect(screen.getByText("Replaced")).toBeDefined();
  });

  it("shows read-only rows first", () => {
    render(
      <KeyValueTable
        rows={[]}
        label="Header"
        onChange={vi.fn()}
        fixedRows={[{ key: "Accept", value: "*/*" }]}
        fixedRowsLabel="Added by Banqeer"
      />,
    );
    expect(screen.getByText("Accept")).toBeDefined();
    expect(screen.getByLabelText("Added by Banqeer")).toBeDefined();
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
  });

  it("does not call onChange without edits", () => {
    const onChange = vi.fn();
    render(<KeyValueTable rows={[]} label="Header" onChange={onChange} />);
    expect(screen.getByRole("group", { name: "Headers" })).toBeDefined();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("highlights variables in keys and values", () => {
    const { container } = render(
      <VariablesContext.Provider value={resolveVariable}>
        <Harness initial={[{ key: "X-{{id}}", value: "{{baseUrl}}", enabled: true }]} />
      </VariablesContext.Provider>,
    );
    expect(highlighted(container)).toEqual([
      ["{{id}}", "unresolved"],
      ["{{baseUrl}}", "resolved"],
    ]);
  });
});
