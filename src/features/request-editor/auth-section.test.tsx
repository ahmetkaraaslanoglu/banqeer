import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import type { Auth } from "@/lib/ipc/schemas/request";

import { AuthSection } from "./auth-section";

import { VariablesContext, type VariableResolver } from "@/components/editor/variables";

const resolveVariable: VariableResolver = (name) =>
  name === "baseUrl"
    ? { status: "resolved", preview: "https://httpbin.org" }
    : { status: "unresolved", preview: "Not defined in Local" };

function highlighted(container: ParentNode) {
  return [...container.querySelectorAll<HTMLElement>("[data-variable]")].map((node) => [
    node.textContent,
    node.dataset["variable"],
  ]);
}

let latest: Auth | null = null;

function Harness({ initial }: { initial: Auth }) {
  const [auth, setAuth] = useState(initial);
  return (
    <AuthSection
      auth={auth}
      onChange={(next) => {
        latest = next;
        setAuth(next);
      }}
    />
  );
}

async function chooseType(name: string) {
  await userEvent.click(screen.getByRole("button", { name: "Auth type" }));
  await userEvent.click(screen.getByRole("menuitemradio", { name }));
}

describe("AuthSection", () => {
  afterEach(() => {
    cleanup();
    latest = null;
  });

  it("fills Basic auth with a masked password", async () => {
    render(<Harness initial={{ type: "none" }} />);
    expect(screen.getByText("This request does not use authorization.")).toBeDefined();
    await chooseType("Basic");
    await userEvent.type(screen.getByLabelText("Username"), "ada");
    const password = screen.getByLabelText("Password");
    expect(password.getAttribute("type")).toBe("password");
    await userEvent.type(password, "pw");
    expect(latest).toEqual({ type: "basic", username: "ada", password: "pw" });

    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(password.getAttribute("type")).toBe("text");
    await userEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(password.getAttribute("type")).toBe("password");
  });

  it("fills a bearer token", async () => {
    render(<Harness initial={{ type: "none" }} />);
    await chooseType("Bearer Token");
    await userEvent.type(screen.getByLabelText("Token"), "t");
    expect(latest).toEqual({ type: "bearer", token: "t" });
    expect(screen.getByText("Sent as the Authorization header.")).toBeDefined();
  });

  it("fills an API key and moves it to the query", async () => {
    render(<Harness initial={{ type: "bearer", token: "old" }} />);
    await chooseType("API Key");
    expect(latest).toEqual({ type: "apiKey", key: "", value: "", in: "header" });
    await userEvent.type(screen.getByLabelText("Key"), "X-Key");
    await userEvent.type(screen.getByLabelText("Value"), "v");
    expect(screen.getByText("Sent as the X-Key header.")).toBeDefined();

    await userEvent.click(screen.getByRole("button", { name: "Add to" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Query params" }));
    expect(latest).toEqual({ type: "apiKey", key: "X-Key", value: "v", in: "query" });
    expect(screen.getByText("Added as the last query parameter.")).toBeDefined();
  });

  it("highlights variables in auth fields, never in a masked one", async () => {
    const { container } = render(
      <VariablesContext.Provider value={resolveVariable}>
        <Harness initial={{ type: "basic", username: "{{baseUrl}}", password: "{{id}}" }} />
      </VariablesContext.Provider>,
    );
    expect(highlighted(container)).toEqual([["{{baseUrl}}", "resolved"]]);
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(highlighted(container)).toEqual([
      ["{{baseUrl}}", "resolved"],
      ["{{id}}", "unresolved"],
    ]);
  });
});
