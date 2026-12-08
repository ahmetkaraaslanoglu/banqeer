import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IDLE_EXECUTION, useTabsStore, type Tab } from "@/features/tabs/store";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";

import { UrlBar } from "./url-bar";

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

vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

const send = vi.fn(() => Promise.resolve());
const cancel = vi.fn(() => Promise.resolve());

function currentTab(): Tab {
  const found = useTabsStore.getState().tabs[0];
  if (!found) throw new Error("no tab");
  return found;
}

function ConnectedUrlBar() {
  const tab = useTabsStore((state) => state.tabs[0]);
  return tab ? <UrlBar tab={tab} /> : null;
}

describe("UrlBar", () => {
  beforeEach(() => {
    send.mockClear();
    cancel.mockClear();
    useTabsStore.setState({
      tabs: [
        {
          id: "t1",
          requestId: null,
          collectionId: null,
          folderId: null,
          title: "Untitled request",
          draft: createEmptyDraft(),
          savedDraft: null,
        },
      ],
      activeTabId: "t1",
      executions: {},
      status: "idle",
      error: null,
      send,
      cancel,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("updates the method from our own menu and the URL", async () => {
    render(<ConnectedUrlBar />);
    await userEvent.click(screen.getByRole("button", { name: "Method" }));
    const items = screen.getAllByRole("menuitemradio");
    expect(items.map((item) => item.textContent)).toEqual([
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "HEAD",
      "OPTIONS",
    ]);
    expect(items[0]?.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(screen.getByRole("menuitemradio", { name: "PATCH" }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("button", { name: "Method" }).textContent).toBe("PATCH");
    await userEvent.type(screen.getByRole("textbox", { name: "URL" }), "https://x.io/a?b=1");
    expect(currentTab().draft.method).toBe("PATCH");
    expect(currentTab().draft.url).toBe("https://x.io/a");
    expect(currentTab().draft.params).toEqual([{ key: "b", value: "1", enabled: true }]);
  });

  it("fills params while typing and keeps what the user typed", async () => {
    render(<ConnectedUrlBar />);
    const url = screen.getByRole("textbox", { name: "URL" });
    await userEvent.type(url, "https://x.io?a=1&b=");
    expect(url).toHaveProperty("value", "https://x.io?a=1&b=");
    expect(currentTab().draft).toMatchObject({
      url: "https://x.io",
      params: [
        { key: "a", value: "1", enabled: true },
        { key: "b", value: "", enabled: true },
      ],
    });
  });

  it("shows params edited elsewhere and keeps disabled params", async () => {
    render(<ConnectedUrlBar />);
    const url = screen.getByRole("textbox", { name: "URL" });
    await userEvent.type(url, "https://x.io?a=1");
    act(() => {
      useTabsStore.getState().updateDraft("t1", {
        ...currentTab().draft,
        params: [
          { key: "a", value: "2", enabled: true },
          { key: "off", value: "x", enabled: false },
        ],
      });
    });
    expect(url).toHaveProperty("value", "https://x.io?a=2");

    await userEvent.type(url, "&c");
    expect(currentTab().draft.params).toEqual([
      { key: "a", value: "2", enabled: true },
      { key: "off", value: "x", enabled: false },
      { key: "c", value: "", enabled: true },
    ]);
  });

  it("sends with the button and with Cmd/Ctrl+Enter", async () => {
    render(<ConnectedUrlBar />);
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(send).toHaveBeenCalledWith("t1");

    const url = screen.getByRole("textbox", { name: "URL" });
    await userEvent.type(url, "{Meta>}{Enter}{/Meta}");
    await userEvent.type(url, "{Control>}{Enter}{/Control}");
    await userEvent.type(url, "{Enter}");
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("shows Cancel while sending", async () => {
    useTabsStore.setState({
      executions: { t1: { ...IDLE_EXECUTION, status: "sending", executionId: "e1" } },
    });
    render(<ConnectedUrlBar />);
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalledWith("t1");

    await userEvent.type(screen.getByRole("textbox", { name: "URL" }), "{Meta>}{Enter}{/Meta}");
    expect(send).not.toHaveBeenCalled();
  });

  it("highlights variables in the URL", async () => {
    const { container } = render(
      <VariablesContext.Provider value={resolveVariable}>
        <ConnectedUrlBar />
      </VariablesContext.Provider>,
    );
    await userEvent.type(screen.getByRole("textbox", { name: "URL" }), "{{{{baseUrl}}/{{{{id}}");
    expect(highlighted(container)).toEqual([
      ["{{baseUrl}}", "resolved"],
      ["{{id}}", "unresolved"],
    ]);
  });
});
