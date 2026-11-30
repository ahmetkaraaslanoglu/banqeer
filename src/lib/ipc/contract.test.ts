// IPC contract tests (ADR-0005): fixtures are written by the Rust test
// `src-tauri/tests/ipc_fixtures.rs` and must parse with the Zod schemas.
import { describe, expect, it } from "vitest";
import { z } from "zod";

import appErrorFixture from "../../../fixtures/ipc/app_error.json";
import appInfoFixture from "../../../fixtures/ipc/app_info.json";
import httpSettingsFixture from "../../../fixtures/ipc/http_settings.json";
import requestDraftFixture from "../../../fixtures/ipc/request_draft.json";
import { AppErrorSchema, ERROR_CODES } from "./errors";
import { AppInfoSchema } from "./schemas/app";
import { createEmptyDraft, HTTP_METHODS, RequestDraftSchema } from "./schemas/request";
import { HttpSettingsSchema } from "./schemas/settings";

describe("IPC contract fixtures", () => {
  it("app_info.json matches AppInfoSchema", () => {
    expect(() => AppInfoSchema.parse(appInfoFixture)).not.toThrow();
  });

  it("app_error.json matches AppErrorSchema and covers every error code", () => {
    const errors = z.array(AppErrorSchema).parse(appErrorFixture);
    expect(errors.map((error) => error.code)).toEqual([...ERROR_CODES]);
  });

  it("http_settings.json matches HttpSettingsSchema", () => {
    const settings = z.array(HttpSettingsSchema).parse(httpSettingsFixture);
    expect(settings).toHaveLength(2);
  });

  it("request_draft.json matches RequestDraftSchema and covers every variant", () => {
    const drafts = z.array(RequestDraftSchema).parse(requestDraftFixture);
    expect(drafts[0]).toEqual(createEmptyDraft());

    const set = (values: string[]) => [...new Set(values)].sort();
    expect(set(drafts.map((draft) => draft.method))).toEqual(set([...HTTP_METHODS]));
    expect(set(drafts.map((draft) => draft.body.type))).toEqual(
      set(["none", "json", "raw", "formUrlEncoded", "multipart", "binary"]),
    );
    expect(set(drafts.map((draft) => draft.auth.type))).toEqual(
      set(["none", "basic", "bearer", "apiKey"]),
    );

    const binaryPaths = drafts.flatMap((draft) =>
      draft.body.type === "binary" ? [draft.body.filePath] : [],
    );
    expect(binaryPaths).toContain(null);
    expect(binaryPaths.some((path) => typeof path === "string")).toBe(true);

    const partKinds = drafts.flatMap((draft) =>
      draft.body.type === "multipart" ? draft.body.parts.map((part) => part.kind) : [],
    );
    expect(set(partKinds)).toEqual(["file", "text"]);

    const apiKeyLocations = drafts.flatMap((draft) =>
      draft.auth.type === "apiKey" ? [draft.auth.in] : [],
    );
    expect(set(apiKeyLocations)).toEqual(["header", "query"]);
  });
});
