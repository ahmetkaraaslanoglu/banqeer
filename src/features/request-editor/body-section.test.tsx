import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RequestBody } from "@/lib/ipc/schemas/request";

import { BodySection } from "./body-section";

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

const pickFileMock = vi.hoisted(() => vi.fn<() => Promise<string | null>>());
vi.mock("./pick-file", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./pick-file")>()),
  pickFile: pickFileMock,
}));

let latest: RequestBody | null = null;

function Harness({ initial }: { initial: RequestBody }) {
  const [body, setBody] = useState(initial);
  return (
    <BodySection
      body={body}
      onChange={(next) => {
        latest = next;
        setBody(next);
      }}
    />
  );
}

async function chooseType(name: string) {
  await userEvent.click(screen.getByRole("button", { name: "Body type" }));
  await userEvent.click(screen.getByRole("menuitemradio", { name }));
}

describe("BodySection", () => {
  beforeEach(() => {
    latest = null;
    pickFileMock.mockReset();
  });
  afterEach(() => {
    cleanup();
  });

  it("switches types and keeps the text between JSON and Raw", async () => {
    render(<Harness initial={{ type: "json", text: '{"a":1}' }} />);
    expect(screen.getByRole("textbox", { name: "Body" }).textContent).toBe('{"a":1}');
    await chooseType("Raw");
    expect(latest).toEqual({ type: "raw", text: '{"a":1}', contentType: "text/plain" });
    expect(screen.getByRole("textbox", { name: "Body" }).textContent).toBe('{"a":1}');

    await chooseType("None");
    expect(screen.getByText("This request has no body.")).toBeDefined();
  });

  it("edits the raw content type by hand and from presets", async () => {
    render(<Harness initial={{ type: "raw", text: "", contentType: "text/plain" }} />);
    const field = screen.getByRole("textbox", { name: "Content type" });
    await userEvent.clear(field);
    await userEvent.type(field, "text/x");
    expect(latest).toMatchObject({ contentType: "text/x" });

    await userEvent.click(screen.getByRole("button", { name: "Content type presets" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "application/xml" }));
    expect(latest).toMatchObject({ contentType: "application/xml" });
  });

  it("edits form fields", async () => {
    render(<Harness initial={{ type: "none" }} />);
    await chooseType("Form URL Encoded");
    await userEvent.type(screen.getByRole("textbox", { name: "New field key" }), "a");
    expect(latest).toEqual({
      type: "formUrlEncoded",
      fields: [{ key: "a", value: "", enabled: true }],
    });
  });

  it("adds multipart text and file parts", async () => {
    pickFileMock.mockResolvedValueOnce("/tmp/photo.png");
    render(<Harness initial={{ type: "multipart", parts: [] }} />);
    await userEvent.type(screen.getByRole("textbox", { name: "New part key" }), "f");
    expect(latest).toEqual({
      type: "multipart",
      parts: [{ kind: "text", key: "f", value: "", enabled: true }],
    });

    await userEvent.click(screen.getByRole("button", { name: "Part 1 kind" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "File" }));
    expect(latest).toEqual({
      type: "multipart",
      parts: [{ kind: "file", key: "f", filePath: "", enabled: true }],
    });

    await userEvent.click(screen.getByRole("button", { name: "Part 1 file" }));
    expect(latest).toEqual({
      type: "multipart",
      parts: [{ kind: "file", key: "f", filePath: "/tmp/photo.png", enabled: true }],
    });
    expect(screen.getByRole("button", { name: "Part 1 file" }).textContent).toBe("photo.png");
  });

  it("chooses and clears a binary file; cancel keeps the body", async () => {
    pickFileMock.mockResolvedValueOnce(null).mockResolvedValueOnce("/data/blob.bin");
    render(<Harness initial={{ type: "binary", filePath: null }} />);
    await userEvent.click(screen.getByRole("button", { name: "Choose file" }));
    expect(latest).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Choose file" }));
    expect(latest).toEqual({ type: "binary", filePath: "/data/blob.bin" });
    expect(screen.getByText("blob.bin")).toBeDefined();

    await userEvent.click(screen.getByRole("button", { name: "Clear file" }));
    expect(latest).toEqual({ type: "binary", filePath: null });
  });

  it("highlights variables in the body editor", () => {
    render(
      <VariablesContext.Provider value={resolveVariable}>
        <Harness initial={{ type: "json", text: '{"url": "{{baseUrl}}"}' }} />
      </VariablesContext.Provider>,
    );
    const editor = screen.getByRole("textbox", { name: "Body" });
    expect(highlighted(editor)).toEqual([["{{baseUrl}}", "resolved"]]);
  });
});
