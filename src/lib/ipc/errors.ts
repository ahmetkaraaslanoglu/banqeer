import { z } from "zod";

import "./zod-config";

/** Error codes, in the order of `docs/architecture/ipc-contracts.md`. */
export const ERROR_CODES = [
  "validation",
  "not_found",
  "conflict",
  "database",
  "network",
  "cancelled",
  "io",
  "parse",
  "internal",
] as const;

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const NetworkErrorKindSchema = z.enum([
  "dns",
  "connect",
  "tls",
  "timeout",
  "tooManyRedirects",
  "bodyTooLarge",
  "other",
]);
export type NetworkErrorKind = z.infer<typeof NetworkErrorKindSchema>;

/** `AppError`: the error value of every IPC command. */
export const AppErrorSchema = z
  .strictObject({
    code: ErrorCodeSchema,
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine((error, ctx) => {
    if (error.code === "network") {
      const kind = NetworkErrorKindSchema.safeParse(error.details?.["kind"]);
      if (!kind.success) {
        ctx.addIssue({
          code: "custom",
          path: ["details", "kind"],
          message: "network errors need a valid details.kind",
        });
      }
    }
  });
export type AppError = z.infer<typeof AppErrorSchema>;

/** Thrown by `lib/ipc` functions; carries the validated `AppError`. */
export class IpcError extends Error {
  readonly appError: AppError;

  constructor(appError: AppError) {
    super(appError.message);
    this.name = "IpcError";
    this.appError = appError;
  }

  get code(): ErrorCode {
    return this.appError.code;
  }
}
