import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ContextMenu, Popover } from "radix-ui";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Hint } from "./hint";

describe("Hint", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows its content on hover", async () => {
    render(
      <Hint content="Clear history">
        <button type="button">X</button>
      </Hint>,
    );
    await userEvent.hover(screen.getByRole("button", { name: "X" }));
    expect((await screen.findByRole("tooltip")).textContent).toBe("Clear history");
  });

  it("shows nothing without content", async () => {
    render(
      <Hint content={null}>
        <button type="button">X</button>
      </Hint>,
    );
    await userEvent.hover(screen.getByRole("button", { name: "X" }));
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("only opens for cut-off text when asked to", async () => {
    render(
      <Hint content="A long name" whenTruncated>
        <span tabIndex={0}>A long name</span>
      </Hint>,
    );
    const span = screen.getByText("A long name");
    await userEvent.hover(span);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(screen.queryByRole("tooltip")).toBeNull();

    await userEvent.unhover(span);
    vi.spyOn(span, "scrollWidth", "get").mockReturnValue(200);
    vi.spyOn(span, "clientWidth", "get").mockReturnValue(100);
    await userEvent.hover(span);
    expect((await screen.findByRole("tooltip")).textContent).toBe("A long name");
  });

  it("passes props through, so it works inside other asChild triggers", () => {
    const onOpenChange = vi.fn();
    render(
      <ContextMenu.Root onOpenChange={onOpenChange}>
        <ContextMenu.Trigger asChild>
          <Hint content="Row">
            <div>Row</div>
          </Hint>
        </ContextMenu.Trigger>
      </ContextMenu.Root>,
    );
    fireEvent.contextMenu(screen.getByText("Row"));
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  it("keeps the outer menu's open state on the trigger", async () => {
    render(
      <Popover.Root>
        <Popover.Trigger asChild>
          <Hint content="Pick">
            <button type="button">Pick</button>
          </Hint>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content>Menu</Popover.Content>
        </Popover.Portal>
      </Popover.Root>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Pick" }));
    expect(screen.getByRole("button", { name: "Pick" }).getAttribute("data-state")).toBe("open");
  });
});
