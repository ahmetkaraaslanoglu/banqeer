import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { usePointerDrag } from "./use-pointer-drag";

const onMove = vi.fn();
const onDrop = vi.fn();
const onEnd = vi.fn();
const onClick = vi.fn();

function Harness() {
  const { active, start } = usePointerDrag<string>({ onMove, onDrop, onEnd });
  return (
    <div>
      <button
        type="button"
        onPointerDown={(event) => {
          start("item", event);
        }}
        onClick={onClick}
      >
        Row
      </button>
      <span data-testid="state">{active ? `dragging ${active.payload}` : "idle"}</span>
    </div>
  );
}

function pointer(type: string, x: number, y: number) {
  act(() => {
    window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));
  });
}

describe("usePointerDrag", () => {
  afterEach(() => {
    cleanup();
    for (const mock of [onMove, onDrop, onEnd, onClick]) mock.mockReset();
  });

  it("stays a click below the threshold", () => {
    render(<Harness />);
    const row = screen.getByRole("button", { name: "Row" });
    fireEvent.pointerDown(row, { button: 0, clientX: 10, clientY: 10 });
    pointer("pointermove", 12, 11);
    pointer("pointerup", 12, 11);
    fireEvent.click(row);
    expect(onMove).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("drags past the threshold, drops, and swallows the click after it", () => {
    render(<Harness />);
    const row = screen.getByRole("button", { name: "Row" });
    fireEvent.pointerDown(row, { button: 0, clientX: 10, clientY: 10 });
    pointer("pointermove", 10, 30);
    expect(screen.getByTestId("state").textContent).toBe("dragging item");
    expect(onMove).toHaveBeenCalledWith("item", { x: 10, y: 30 });
    pointer("pointerup", 10, 40);
    expect(onDrop).toHaveBeenCalledWith("item", { x: 10, y: 40 });
    expect(onEnd).toHaveBeenCalled();
    expect(screen.getByTestId("state").textContent).toBe("idle");
    fireEvent.click(row);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("cancels with Escape", () => {
    render(<Harness />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Row" }), {
      button: 0,
      clientX: 0,
      clientY: 0,
    });
    pointer("pointermove", 0, 20);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onEnd).toHaveBeenCalled();
    pointer("pointerup", 0, 30);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("ignores other buttons", () => {
    render(<Harness />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Row" }), {
      button: 1,
      clientX: 0,
      clientY: 0,
    });
    pointer("pointermove", 0, 40);
    expect(onMove).not.toHaveBeenCalled();
  });
});
