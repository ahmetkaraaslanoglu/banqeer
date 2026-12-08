import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useToastStore } from "@/lib/toast";

import { AboutPage } from "./about-page";

const openAppLink = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ipc/commands/app", () => ({
  getAppInfo: vi.fn(() => Promise.resolve({ name: "Banqeer", version: "1.0.0" })),
  openAppLink,
}));

describe("AboutPage", () => {
  beforeEach(() => {
    openAppLink.mockReset();
    openAppLink.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the version and no build details", async () => {
    render(<AboutPage />);
    expect((await screen.findByTestId("about-version")).textContent).toBe("Version 1.0.0");
    expect(screen.queryByText("Built with")).toBeNull();
  });

  it("opens the project pages", async () => {
    render(<AboutPage />);
    await userEvent.click(screen.getByRole("button", { name: "Open on GitHub" }));
    await userEvent.click(screen.getByRole("button", { name: "Report an issue" }));
    await userEvent.click(screen.getByRole("button", { name: "View license" }));
    expect(openAppLink.mock.calls).toEqual([["repository"], ["issues"], ["license"]]);
  });

  it("reports a page that could not be opened", async () => {
    openAppLink.mockRejectedValueOnce(new Error("The page could not be opened."));
    render(<AboutPage />);
    await userEvent.click(screen.getByRole("button", { name: "Open on GitHub" }));
    await vi.waitFor(() => {
      expect(useToastStore.getState().toasts.map((item) => item.title)).toContain(
        "Couldn't open the page",
      );
    });
  });
});
