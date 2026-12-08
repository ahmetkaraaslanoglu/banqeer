import { describe, expect, it } from "vitest";

import { describeRequestError } from "./error-text";

function network(kind: string) {
  return { code: "network" as const, message: "m", details: { kind } };
}

describe("describeRequestError", () => {
  it("names each network failure and offers settings where they help", () => {
    expect(describeRequestError(network("dns"))).toMatchObject({
      title: "Couldn't find the server",
      action: null,
    });
    expect(describeRequestError(network("connect")).title).toBe("Couldn't connect to the server");
    expect(describeRequestError(network("timeout"))).toMatchObject({
      title: "The request timed out",
      action: "Change timeout",
    });
    expect(describeRequestError(network("tls"))).toMatchObject({ action: "Open settings" });
    expect(describeRequestError(network("tooManyRedirects")).title).toBe("Too many redirects");
    expect(describeRequestError(network("bodyTooLarge")).title).toBe("The response is too large");
    expect(describeRequestError(network("other")).title).toBe("The request failed");
    expect(describeRequestError(network("unknown")).title).toBe("The request failed");
  });

  it("explains failures before sending", () => {
    expect(describeRequestError({ code: "validation", message: "m" }).title).toBe(
      "The request couldn't be sent",
    );
    expect(describeRequestError({ code: "io", message: "m" }).title).toBe(
      "The request couldn't be sent",
    );
    expect(describeRequestError({ code: "internal", message: "m" }).title).toBe(
      "The request failed",
    );
  });
});
