import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useTabsStore, type Tab } from "@/features/tabs/store";
import { createEmptyDraft, type RequestDraft } from "@/lib/ipc/schemas/request";

import { RequestEditor } from "./request-editor";

vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));
vi.mock("@/lib/ipc/commands/app", () => ({
  getAppInfo: vi.fn(() => Promise.resolve({ name: "banqeer", version: "1.0.0" })),
}));

function tab(id: string, draft: RequestDraft): Tab {
  return {
    id,
    requestId: null,
    collectionId: null,
    folderId: null,
    title: id,
    draft,
    savedDraft: null,
  };
}

function Connected() {
  const active = useTabsStore((state) => state.tabs.find((t) => t.id === state.activeTabId));
  return active ? <RequestEditor tab={active} /> : null;
}

const current = () => useTabsStore.getState().tabs[0]?.draft;

describe("RequestEditor", () => {
  beforeEach(() => {
    useTabsStore.setState({
      tabs: [
        tab("t1", {
          ...createEmptyDraft(),
          params: [
            { key: "a", value: "1", enabled: true },
            { key: "b", value: "", enabled: false },
          ],
          body: { type: "json", text: "" },
          auth: { type: "bearer", token: "x" },
        }),
        tab("t2", createEmptyDraft()),
      ],
      activeTabId: "t1",
      executions: {},
      status: "ready",
      error: null,
    });
  });
  afterEach(() => {
    cleanup();
  });

  it("labels sections with counts and types", () => {
    render(<Connected />);
    const names = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(names).toEqual(["Params1", "Headers", "BodyJSON", "AuthBearer Token"]);
    expect(screen.getByRole("tablist", { name: "Request sections" })).toBeDefined();
  });

  it("edits params, headers, and auth into the draft", async () => {
    render(<Connected />);
    await userEvent.type(screen.getByRole("textbox", { name: "Param 1 value" }), "0");
    expect(current()?.params[0]).toEqual({ key: "a", value: "10", enabled: true });

    await userEvent.click(screen.getByRole("tab", { name: "Headers" }));
    await userEvent.type(screen.getByRole("textbox", { name: "New header key" }), "X");
    expect(current()?.headers).toEqual([{ key: "X", value: "", enabled: true }]);
    expect(await screen.findByText("banqeer/1.0.0")).toBeDefined();
    expect(screen.getByText("Bearer …")).toBeDefined();
    expect(screen.getAllByLabelText("Added by banqeer")).toHaveLength(5);
    expect(screen.queryByRole("textbox", { name: /User-Agent/ })).toBeNull();

    await userEvent.click(screen.getByRole("tab", { name: /Auth/ }));
    await userEvent.click(screen.getByRole("button", { name: "Auth type" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "No Auth" }));
    expect(current()?.auth).toEqual({ type: "none" });
  });

  it("remembers the open section per tab", async () => {
    render(<Connected />);
    await userEvent.click(screen.getByRole("tab", { name: /Body/ }));
    useTabsStore.setState({ activeTabId: "t2" });
    expect(await screen.findByRole("tab", { name: "Params", selected: true })).toBeDefined();
    useTabsStore.setState({ activeTabId: "t1" });
    expect(await screen.findByRole("tab", { name: /Body/, selected: true })).toBeDefined();
  });
});
