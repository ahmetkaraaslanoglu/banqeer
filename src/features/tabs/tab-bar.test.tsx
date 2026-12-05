import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSaveAs } from "@/features/collections/tree-state";
import { useEnvironmentsStore } from "@/features/environments/store";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";

import { useTabsStore, type Tab } from "./store";
import { TabBar } from "./tab-bar";

vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

function tab(id: string, title: string, overrides: Partial<Tab> = {}): Tab {
  return {
    id,
    requestId: null,
    collectionId: null,
    folderId: null,
    title,
    draft: createEmptyDraft(),
    savedDraft: null,
    ...overrides,
  };
}

const clean = tab("t1", "Health");
const dirty = tab("t2", "Create user", {
  draft: { ...createEmptyDraft(), method: "POST", url: "https://example.com" },
});

function state() {
  return useTabsStore.getState();
}

describe("TabBar", () => {
  beforeEach(() => {
    useTabsStore.setState({
      tabs: [clean, dirty],
      activeTabId: "t1",
      executions: {},
      status: "idle",
      error: null,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders tabs with method, title, active state, and dirty dot", () => {
    render(<TabBar />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((item) => item.textContent)).toEqual(["GETHealth", "POSTCreate user"]);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("false");
    expect(
      within(tabs[1] as HTMLElement).getByRole("img", { name: "Unsaved changes" }),
    ).toBeDefined();
    expect(within(tabs[0] as HTMLElement).queryByRole("img")).toBeNull();
  });

  it("activates a tab on click", async () => {
    render(<TabBar />);
    await userEvent.click(screen.getByRole("tab", { name: /Create user/ }));
    expect(state().activeTabId).toBe("t2");
  });

  it("closes a clean tab at once", async () => {
    render(<TabBar />);
    await userEvent.click(screen.getByRole("button", { name: "Close Health" }));
    expect(state().tabs.map((item) => item.id)).toEqual(["t2"]);
  });

  it("closes a tab with a middle click", () => {
    render(<TabBar />);
    fireEvent(
      screen.getByRole("tab", { name: /Health/ }),
      new MouseEvent("auxclick", { bubbles: true, button: 1 }),
    );
    expect(state().tabs.map((item) => item.id)).toEqual(["t2"]);
  });

  it("asks before closing a dirty tab", async () => {
    render(<TabBar />);
    await userEvent.click(screen.getByRole("button", { name: "Close Create user" }));
    expect(screen.getByRole("alertdialog", { name: "Close without saving?" })).toBeDefined();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(state().tabs).toHaveLength(2);
    expect(screen.queryByRole("alertdialog")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Close Create user" }));
    await userEvent.click(screen.getByRole("button", { name: "Don't save" }));
    expect(state().tabs.map((item) => item.id)).toEqual(["t1"]);
  });

  it("saves a scratch tab through Save as before closing", async () => {
    render(<TabBar />);
    await userEvent.click(screen.getByRole("button", { name: "Close Create user" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const saveAs = useSaveAs.getState();
    expect(saveAs.tabId).toBe("t2");
    expect(state().tabs).toHaveLength(2);
    act(() => {
      saveAs.afterSave?.();
    });
    expect(state().tabs.map((item) => item.id)).toEqual(["t1"]);
    useSaveAs.getState().close();
  });

  it("saves a linked tab in place, then closes it", async () => {
    const saveTab = vi.fn(() => Promise.resolve({} as never));
    useTabsStore.setState({
      tabs: [
        clean,
        { ...dirty, requestId: "r1", collectionId: "c1", savedDraft: createEmptyDraft() },
      ],
      saveTab,
    });
    render(<TabBar />);
    await userEvent.click(screen.getByRole("button", { name: "Close Create user" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saveTab).toHaveBeenCalledWith("t2");
    expect(state().tabs.map((item) => item.id)).toEqual(["t1"]);
  });

  it("opens a new tab", async () => {
    render(<TabBar />);
    await userEvent.click(screen.getByRole("button", { name: "New tab" }));
    expect(state().tabs).toHaveLength(3);
    expect(state().activeTabId).toBe(state().tabs[2]?.id);
  });

  it("shows the environment picker at the end of the row", () => {
    useEnvironmentsStore.setState({ environments: [] });
    render(<TabBar />);
    expect(screen.getByRole("button", { name: "Environment" }).textContent).toBe("No environment");
  });
});
