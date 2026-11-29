// IPC contract tests (ADR-0005): fixtures are written by the Rust test
// `src-tauri/tests/ipc_fixtures.rs` and must parse with the Zod schemas.
import { describe, expect, it } from "vitest";
import { z } from "zod";

import appErrorFixture from "../../../fixtures/ipc/app_error.json";
import appInfoFixture from "../../../fixtures/ipc/app_info.json";
import { AppErrorSchema, ERROR_CODES } from "./errors";
import { AppInfoSchema } from "./schemas/app";

describe("IPC contract fixtures", () => {
  it("app_info.json matches AppInfoSchema", () => {
    expect(() => AppInfoSchema.parse(appInfoFixture)).not.toThrow();
  });

  it("app_error.json matches AppErrorSchema and covers every error code", () => {
    const errors = z.array(AppErrorSchema).parse(appErrorFixture);
    expect(errors.map((error) => error.code)).toEqual([...ERROR_CODES]);
  });
});
