import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { invokeCommand } from "./client";
import { IpcError } from "./errors";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const Schema = z.strictObject({ name: z.string() });

async function captureError(promise: Promise<unknown>): Promise<IpcError> {
  try {
    await promise;
  } catch (error: unknown) {
    if (error instanceof IpcError) return error;
    throw error;
  }
  throw new Error("expected the call to reject");
}

describe("invokeCommand", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("returns the validated result", async () => {
    invokeMock.mockResolvedValue({ name: "banqeer" });

    await expect(invokeCommand("app_info", undefined, Schema)).resolves.toEqual({
      name: "banqeer",
    });
    expect(invokeMock).toHaveBeenCalledWith("app_info", undefined);
  });

  it("reports a Zod-invalid result as an internal AppError", async () => {
    invokeMock.mockResolvedValue({ title: "secret-value" });

    const error = await captureError(invokeCommand("app_info", undefined, Schema));
    expect(error.code).toBe("internal");
    expect(error.appError.message).not.toContain("secret-value");
  });

  it("passes a valid AppError from Rust through", async () => {
    invokeMock.mockRejectedValue({
      code: "not_found",
      message: "Missing.",
    });

    const error = await captureError(invokeCommand("app_info", undefined, Schema));
    expect(error.appError).toEqual({ code: "not_found", message: "Missing." });
  });

  it("reports a malformed error as an internal AppError", async () => {
    invokeMock.mockRejectedValue("plain string failure");

    const error = await captureError(invokeCommand("app_info", undefined, Schema));
    expect(error.code).toBe("internal");
  });

  it("rejects a network error without a valid kind", async () => {
    invokeMock.mockRejectedValue({ code: "network", message: "Failed." });

    const error = await captureError(invokeCommand("app_info", undefined, Schema));
    expect(error.code).toBe("internal");
  });
});
