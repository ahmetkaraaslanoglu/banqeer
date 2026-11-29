import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IpcError } from "@/lib/ipc/errors";
import { AppShell } from "./app-shell";

const getAppInfoMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ipc/commands/app", () => ({ getAppInfo: getAppInfoMock }));
// CodeMirror needs layout APIs that jsdom lacks; the shell test does not need it.
vi.mock("@/components/editor/code-editor", () => ({ CodeEditor: () => null }));

describe("AppShell", () => {
  beforeEach(() => {
    getAppInfoMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the app name and version from app_info", async () => {
    getAppInfoMock.mockResolvedValue({ name: "Banqeer", version: "0.1.0" });

    render(<AppShell />);

    expect((await screen.findByTestId("app-info")).textContent).toBe("Banqeer 0.1.0");
    expect(screen.getByRole("complementary", { name: "Sidebar" })).toBeDefined();
  });

  it("shows the error and retries", async () => {
    getAppInfoMock
      .mockRejectedValueOnce(new IpcError({ code: "internal", message: "Boom." }))
      .mockResolvedValueOnce({ name: "Banqeer", version: "0.1.0" });

    render(<AppShell />);

    expect((await screen.findByRole("alert")).textContent).toBe("Boom.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect((await screen.findByTestId("app-info")).textContent).toBe("Banqeer 0.1.0");
  });
});
