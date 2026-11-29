import { invoke, type InvokeArgs } from "@tauri-apps/api/core";
import type { z } from "zod";

import "./zod-config";
import { AppErrorSchema, IpcError, type AppError } from "./errors";

/**
 * The only caller of Tauri's `invoke`. Validates the success value with
 * `schema` and the error value with `AppErrorSchema`. Anything that does not
 * match the contract is reported as an `internal` AppError.
 *
 * Messages never include the received values (they may contain user data).
 */
export async function invokeCommand<Schema extends z.ZodType>(
  command: string,
  args: InvokeArgs | undefined,
  schema: Schema,
): Promise<z.output<Schema>> {
  let raw: unknown;
  try {
    raw = await invoke<unknown>(command, args);
  } catch (error: unknown) {
    throw new IpcError(toAppError(command, error));
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new IpcError({
      code: "internal",
      message: `Unexpected response from "${command}".`,
      details: { command },
    });
  }
  return parsed.data;
}

function toAppError(command: string, error: unknown): AppError {
  const parsed = AppErrorSchema.safeParse(error);
  if (parsed.success) {
    return parsed.data;
  }
  return {
    code: "internal",
    message: `Unexpected error from "${command}".`,
    details: { command },
  };
}
