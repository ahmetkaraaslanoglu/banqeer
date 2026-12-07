import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSaveAs } from "@/features/collections/tree-state";
import { useEnvironmentsStore } from "@/features/environments/store";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";

import { useTabsStore, type Tab } from "./store";
import { TabBar } from "./tab-bar";

vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

const menuEvents = vi.hoisted(() => ({ handler: null as (() => void) | null }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn((_event: string, handler: () => void) => {
    menuEvents.handler = handler;
    return Promise.resolve(() => {
      menuEvents.handler = null;
    });
  }),
}));

/** The native menu's "Close Tab" (Cmd+W on macOS). */
async function menuCloseTab() {
  await vi.waitFor(() => {
    expect(menuEvents.handler).not.toBeNull();
  });
  act(() => {
    menuEvents.handler?.();
  });
}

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
    // An outline button: its own text color, not the primary button's.
    const dontSave = screen.getByRole("button", { name: "Don't save" });
    expect(dontSave.className).toContain("border");
    expect(dontSave.className).not.toContain("text-primary-foreground");
    await userEvent.click(dontSave);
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

  describe("Cmd+W / Ctrl+W", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("closes the active clean tab from the macOS menu", async () => {
      render(<TabBar />);
      await menuCloseTab();
      expect(state().tabs.map((item) => item.id)).toEqual(["t2"]);
    });

    it("asks before closing an active dirty tab", async () => {
      useTabsStore.setState({ activeTabId: "t2" });
      render(<TabBar />);
      await menuCloseTab();
      expect(screen.getByRole("alertdialog", { name: "Close without saving?" })).toBeDefined();
      expect(state().tabs).toHaveLength(2);
    });

    it("closes with Ctrl+W on Windows and Linux, not on macOS", async () => {
      vi.stubGlobal("navigator", { ...navigator, platform: "Linux x86_64" });
      render(<TabBar />);
      fireEvent.keyDown(window, { key: "w", ctrlKey: true });
      expect(state().tabs.map((item) => item.id)).toEqual(["t2"]);

      vi.stubGlobal("navigator", { ...navigator, platform: "MacIntel" });
      fireEvent.keyDown(window, { key: "w", ctrlKey: true });
      expect(state().tabs.map((item) => item.id)).toEqual(["t2"]);
    });
  });

  describe("drag to reorder", () => {
    const third = tab("t3", "Orders");

    function dragTab(from: string, overIndex: number, x: number) {
      const tabs = document.querySelectorAll<HTMLElement>("[data-tab-index]");
      const target = tabs[overIndex] as HTMLElement;
      vi.spyOn(target, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 0, 100, 32));
      document.elementFromPoint = vi.fn(() => target);
      fireEvent.pointerDown(screen.getByRole("tab", { name: new RegExp(from) }), {
        button: 0,
        clientX: 0,
        clientY: 0,
      });
      act(() => {
        window.dispatchEvent(new MouseEvent("pointermove", { clientX: x, clientY: 10 }));
      });
    }

    function release(x: number) {
      act(() => {
        window.dispatchEvent(new MouseEvent("pointerup", { clientX: x, clientY: 10 }));
      });
    }

    it("moves a tab right, showing the line first, and keeps the active tab", () => {
      useTabsStore.setState({ tabs: [clean, dirty, third] });
      render(<TabBar />);
      dragTab("Health", 2, 180); // right half of the last tab
      const last = document.querySelectorAll<HTMLElement>("[data-tab-index]")[2] as HTMLElement;
      expect(last.className).toContain("after:bg-primary");
      release(180);
      expect(state().tabs.map((item) => item.id)).toEqual(["t2", "t3", "t1"]);
      expect(state().activeTabId).toBe("t1");
    });

    it("moves a tab left", () => {
      useTabsStore.setState({ tabs: [clean, dirty, third] });
      render(<TabBar />);
      dragTab("Orders", 0, 110); // left half of the first tab
      release(110);
      expect(state().tabs.map((item) => item.id)).toEqual(["t3", "t1", "t2"]);
    });

    it("changes nothing when dropped where it was", () => {
      render(<TabBar />);
      dragTab("Health", 0, 110);
      release(110);
      expect(state().tabs.map((item) => item.id)).toEqual(["t1", "t2"]);
    });
  });

  it("moveTab clamps and ignores unknown tabs", () => {
    useTabsStore.setState({ tabs: [clean, dirty] });
    state().moveTab("t1", 9);
    expect(state().tabs.map((item) => item.id)).toEqual(["t2", "t1"]);
    state().moveTab("missing", 0);
    expect(state().tabs.map((item) => item.id)).toEqual(["t2", "t1"]);
  });
});
