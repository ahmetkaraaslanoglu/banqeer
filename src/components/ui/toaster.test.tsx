import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TOAST_DURATION_MS, toast, useToastStore } from "@/lib/toast";

import { Toaster } from "./toaster";

describe("Toaster", () => {
  beforeEach(() => {
    // Radix's swipe handling asks for pointer capture, which jsdom lacks.
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.releasePointerCapture ??= () => undefined;
    useToastStore.setState({ toasts: [] });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("shows notifications with title, detail, and a close button", async () => {
    render(<Toaster />);
    act(() => {
      toast.error("Couldn't save the request", "Disk full.");
    });
    expect(screen.getByText("Couldn't save the request")).toBeDefined();
    expect(screen.getByText("Disk full.")).toBeDefined();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await vi.waitFor(() => {
      expect(useToastStore.getState().toasts).toEqual([]);
    });
  });

  it("closes success notifications after a while, keeps errors", () => {
    vi.useFakeTimers();
    render(<Toaster />);
    act(() => {
      toast.success("Copied as cURL");
      toast.error("Couldn't copy");
    });
    act(() => {
      vi.advanceTimersByTime(TOAST_DURATION_MS + 100);
    });
    expect(useToastStore.getState().toasts.map((item) => item.title)).toEqual(["Couldn't copy"]);
  });

  it("shows an action button that stays until used", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onClick = vi.fn();
    render(<Toaster />);
    act(() => {
      toast.action("banqeer 1.4.0 is available", "You have 1.3.0.", {
        label: "Download",
        onClick,
      });
    });
    act(() => {
      vi.advanceTimersByTime(TOAST_DURATION_MS + 100);
    });
    const button = screen.getByRole("button", { name: "Download" });
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(useToastStore.getState().toasts).toEqual([]);
    });
  });
});
