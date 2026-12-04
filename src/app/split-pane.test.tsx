import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clampShare, useNavigationStore } from "./navigation";
import { SplitPane } from "./split-pane";

describe("SplitPane", () => {
  beforeEach(() => {
    useNavigationStore.setState({ editorShare: 0.5 });
  });
  afterEach(() => {
    cleanup();
  });

  const separator = () => screen.getByRole("separator", { name: "Resize response" });

  it("renders both panes with the separator values", () => {
    render(<SplitPane top={<p>top</p>} bottom={<p>bottom</p>} />);
    expect(screen.getByText("top")).toBeDefined();
    expect(screen.getByText("bottom")).toBeDefined();
    expect(separator().getAttribute("aria-valuenow")).toBe("50");
    expect(separator().getAttribute("aria-orientation")).toBe("horizontal");
  });

  it("moves with the keyboard, clamps, and resets on double-click", () => {
    render(<SplitPane top={null} bottom={null} />);
    fireEvent.keyDown(separator(), { key: "ArrowDown" });
    expect(useNavigationStore.getState().editorShare).toBeCloseTo(0.55);
    fireEvent.keyDown(separator(), { key: "End" });
    expect(useNavigationStore.getState().editorShare).toBe(0.8);
    fireEvent.keyDown(separator(), { key: "Home" });
    expect(useNavigationStore.getState().editorShare).toBe(0.2);
    fireEvent.keyDown(separator(), { key: "ArrowUp" });
    expect(useNavigationStore.getState().editorShare).toBe(0.2);
    expect(separator().getAttribute("aria-valuenow")).toBe("20");

    fireEvent.doubleClick(separator());
    expect(useNavigationStore.getState().editorShare).toBe(0.5);
  });

  it("follows the pointer while dragging", () => {
    render(<SplitPane top={null} bottom={null} />);
    const handle = separator();
    const container = handle.parentElement as HTMLElement;
    container.getBoundingClientRect = () =>
      ({ top: 100, height: 400, bottom: 500, left: 0, right: 0, width: 0 }) as DOMRect;
    handle.setPointerCapture = () => undefined;
    handle.hasPointerCapture = () => true;
    handle.releasePointerCapture = () => undefined;

    fireEvent.pointerMove(handle, { clientY: 300 });
    expect(useNavigationStore.getState().editorShare).toBe(0.5);
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 200 });
    expect(useNavigationStore.getState().editorShare).toBe(0.25);
    fireEvent.pointerUp(handle, { pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 400 });
    expect(useNavigationStore.getState().editorShare).toBe(0.25);
  });

  it("clamps shares", () => {
    expect(clampShare(0.1)).toBe(0.2);
    expect(clampShare(0.9)).toBe(0.8);
    expect(clampShare(Number.NaN)).toBe(0.5);
  });
});
