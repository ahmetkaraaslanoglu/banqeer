import { describe, expect, it } from "vitest";

import { createEmptyDraft, type RequestDraft } from "@/lib/ipc/schemas/request";

import { autoHeaders, REPLACED_BY_AUTH, REPLACED_BY_MULTIPART } from "./auto-headers";

function draft(patch: Partial<RequestDraft>): RequestDraft {
  return { ...createEmptyDraft(), ...patch };
}

const names = (d: RequestDraft) => autoHeaders(d, "1.2.3").rows.map((row) => row.name);

describe("autoHeaders", () => {
  it("lists the client defaults", () => {
    expect(autoHeaders(draft({}), "1.2.3").rows).toEqual([
      { name: "User-Agent", value: "banqeer/1.2.3" },
      { name: "Accept", value: "*/*" },
      { name: "Accept-Encoding", value: "gzip, br, deflate" },
    ]);
    expect(autoHeaders(draft({}), null).rows[0]).toEqual({ name: "User-Agent", value: "banqeer" });
  });

  it("hides a default that an enabled manual header overrides", () => {
    const d = draft({
      headers: [
        { key: "user-agent", value: "me", enabled: true },
        { key: "Accept", value: "x", enabled: false },
      ],
    });
    expect(names(d)).toEqual(["Accept", "Accept-Encoding"]);
  });

  it("adds the content type of each body", () => {
    const type = (body: RequestDraft["body"]) =>
      autoHeaders(draft({ body }), null).rows.find((row) => row.name === "Content-Type")?.value;
    expect(type({ type: "none" })).toBeUndefined();
    expect(type({ type: "json", text: "" })).toBe("application/json");
    expect(type({ type: "formUrlEncoded", fields: [] })).toBe("application/x-www-form-urlencoded");
    expect(type({ type: "binary", filePath: null })).toBe("application/octet-stream");
    expect(type({ type: "raw", text: "", contentType: " text/csv " })).toBe("text/csv");
    expect(type({ type: "raw", text: "", contentType: " " })).toBeUndefined();
    expect(type({ type: "multipart", parts: [] })).toBe("multipart/form-data; boundary=…");
  });

  it("lets a manual content type win, except for multipart", () => {
    const headers = [{ key: "Content-Type", value: "text/x", enabled: true }];
    expect(autoHeaders(draft({ headers, body: { type: "json", text: "" } }), null)).toEqual({
      rows: expect.not.arrayContaining([
        expect.objectContaining({ name: "Content-Type" }),
      ]) as never,
      notes: {},
    });
    const multipart = autoHeaders(draft({ headers, body: { type: "multipart", parts: [] } }), null);
    expect(multipart.notes).toEqual({ 0: REPLACED_BY_MULTIPART });
    expect(multipart.rows.map((row) => row.name)).toContain("Content-Type");
  });

  it("shows the auth header without its value and notes the replaced row", () => {
    const headers = [
      { key: "x", value: "", enabled: true },
      { key: "authorization", value: "mine", enabled: true },
    ];
    const basic = autoHeaders(
      draft({ headers, auth: { type: "basic", username: "u", password: "secret" } }),
      null,
    );
    expect(basic.rows.at(-1)).toEqual({ name: "Authorization", value: "Basic …" });
    expect(basic.notes).toEqual({ 1: REPLACED_BY_AUTH });
    expect(JSON.stringify(basic)).not.toContain("secret");

    const bearer = autoHeaders(draft({ auth: { type: "bearer", token: "tok" } }), null);
    expect(bearer.rows.at(-1)).toEqual({ name: "Authorization", value: "Bearer …" });

    const apiKey = autoHeaders(
      draft({
        headers: [{ key: "x-api-key", value: "", enabled: true }],
        auth: { type: "apiKey", key: "X-Api-Key", value: "k", in: "header" },
      }),
      null,
    );
    expect(apiKey.rows.at(-1)).toEqual({ name: "X-Api-Key", value: "from Auth" });
    expect(apiKey.notes).toEqual({ 0: REPLACED_BY_AUTH });
  });

  it("adds no header for an API key in the query or without a name", () => {
    expect(
      names(draft({ auth: { type: "apiKey", key: "k", value: "v", in: "query" } })),
    ).toHaveLength(3);
    expect(
      names(draft({ auth: { type: "apiKey", key: "", value: "v", in: "header" } })),
    ).toHaveLength(3);
  });
});
