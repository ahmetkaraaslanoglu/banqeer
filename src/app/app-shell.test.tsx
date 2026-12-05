import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCollectionsStore } from "@/features/collections/store";
import { useEnvironmentsStore } from "@/features/environments/store";
import { useHistoryStore } from "@/features/history/store";
import { useSettingsStore } from "@/features/settings/store";
import { useUiSettingsStore } from "@/features/settings/ui-store";
import { useTabsStore } from "@/features/tabs/store";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";

import { AppShell } from "./app-shell";
import { useNavigationStore } from "./navigation";
import { resetStartup } from "./startup";

const getAppInfoMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ipc/commands/app", () => ({ getAppInfo: getAppInfoMock }));
vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

const failure = { code: "database" as const, message: "The database could not be opened." };

function readyLoad(store: typeof useSettingsStore) {
  return vi.fn(() => {
    store.setState({ status: "ready", error: null });
    return Promise.resolve();
  });
}

function stubStores({ failCollections = false } = {}) {
  for (const store of [useUiSettingsStore, useSettingsStore, useEnvironmentsStore] as const) {
    (store as typeof useSettingsStore).setState({
      status: "idle",
      error: null,
      load: readyLoad(store as typeof useSettingsStore),
    });
  }
  useCollectionsStore.setState({
    status: "idle",
    error: null,
    load: vi.fn(() => {
      useCollectionsStore.setState(
        failCollections ? { status: "error", error: failure } : { status: "ready", error: null },
      );
      return Promise.resolve();
    }),
  });
  useTabsStore.setState({
    tabs: [],
    activeTabId: null,
    executions: {},
    status: "idle",
    error: null,
    load: vi.fn(() => {
      useTabsStore.setState({ status: "ready" });
      return Promise.resolve();
    }),
  });
}

describe("AppShell", () => {
  beforeEach(() => {
    resetStartup();
    useNavigationStore.setState({ section: "collections", sidebarOpen: true });
    getAppInfoMock.mockReset();
    getAppInfoMock.mockResolvedValue({ name: "Banqeer", version: "0.1.0" });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows loading, then the layout with the empty state and version", async () => {
    stubStores();
    let finish: () => void = () => undefined;
    useSettingsStore.setState({
      load: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = () => {
              useSettingsStore.setState({ status: "ready" });
              resolve();
            };
          }),
      ),
    });
    render(<AppShell />);
    expect(screen.getByText("Loading…")).toBeDefined();
    act(() => {
      finish();
    });

    expect(await screen.findByText("No open requests")).toBeDefined();
    expect(screen.getByRole("complementary", { name: "Sidebar" })).toBeDefined();
    expect((await screen.findByTestId("app-info")).textContent).toBe("Banqeer 0.1.0");
  });

  it("opens a new tab from the empty state", async () => {
    stubStores();
    render(<AppShell />);
    await userEvent.click(await screen.findByRole("button", { name: "New request" }));

    expect(useTabsStore.getState().tabs).toHaveLength(1);
    expect(screen.getByRole("textbox", { name: "URL" })).toBeDefined();
    expect(screen.getByRole("tab", { name: /Untitled request/ })).toBeDefined();
  });

  it("switches the sidebar section from the activity bar", async () => {
    stubStores();
    render(<AppShell />);
    const sidebar = await screen.findByRole("complementary", { name: "Sidebar" });
    expect(sidebar.querySelector("h2")?.textContent).toBe("Collections");

    await userEvent.click(screen.getByRole("button", { name: "History" }));
    expect(
      screen.getByRole("complementary", { name: "Sidebar" }).querySelector("h2")?.textContent,
    ).toBe("History");
    await userEvent.click(screen.getByRole("button", { name: "Hide sidebar" }));
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).toBeNull();
  });

  it("shows the environments list in the Environments section", async () => {
    stubStores();
    useEnvironmentsStore.setState({ environments: [] });
    render(<AppShell />);
    await userEvent.click(await screen.findByRole("button", { name: "Environments" }));
    expect(screen.getByText("No environments yet.")).toBeDefined();
  });

  it("highlights variables of the active tab with the active environment", async () => {
    stubStores();
    useEnvironmentsStore.setState({
      environments: [
        {
          id: "e1",
          groupId: null,
          name: "Local",
          isActive: true,
          variables: [{ id: "v1", key: "host", value: "h", isSecret: false, enabled: true }],
        },
      ],
    });
    useTabsStore.setState({
      load: vi.fn(() => {
        useTabsStore.setState({
          status: "ready",
          tabs: [
            {
              id: "t1",
              requestId: null,
              collectionId: null,
              folderId: null,
              title: "Untitled request",
              draft: { ...createEmptyDraft(), url: "{{host}}/{{missing}}" },
              savedDraft: null,
            },
          ],
          activeTabId: "t1",
        });
        return Promise.resolve();
      }),
    });
    const { container } = render(<AppShell />);
    await screen.findByRole("textbox", { name: "URL" });
    const marks = [...container.querySelectorAll<HTMLElement>("main [data-variable]")];
    expect(marks.map((node) => [node.textContent, node.dataset["variable"]])).toEqual([
      ["{{host}}", "resolved"],
      ["{{missing}}", "unresolved"],
    ]);
  });

  it("shows the history list in the History section", async () => {
    stubStores();
    useHistoryStore.setState({
      entries: [],
      status: "idle",
      error: null,
      load: vi.fn(() => {
        useHistoryStore.setState({ status: "ready" });
        return Promise.resolve();
      }),
    });
    render(<AppShell />);
    await userEvent.click(await screen.findByRole("button", { name: "History" }));
    expect(await screen.findByText("No requests sent yet.")).toBeDefined();
  });

  it("offers shortcuts to Collections and History in the empty state", async () => {
    stubStores();
    useNavigationStore.setState({ section: "settings", sidebarOpen: false });
    render(<AppShell />);
    await userEvent.click(await screen.findByRole("button", { name: "Show History" }));
    expect(useNavigationStore.getState()).toMatchObject({ section: "history", sidebarOpen: true });
    await userEvent.click(screen.getByRole("button", { name: "Show Collections" }));
    expect(useNavigationStore.getState().section).toBe("collections");
    expect(screen.getByText("Send")).toBeDefined();
  });

  it("shows Appearance in the Settings section", async () => {
    stubStores();
    render(<AppShell />);
    await userEvent.click(await screen.findByRole("button", { name: "Settings" }));
    expect(screen.getByRole("radiogroup", { name: "Theme" })).toBeDefined();
  });

  it("hides the version when app_info fails", async () => {
    stubStores();
    getAppInfoMock.mockRejectedValue(new Error("no"));
    render(<AppShell />);
    await screen.findByText("No open requests");
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId("app-info")).toBeNull();
  });

  it("shows a startup error and retries", async () => {
    stubStores({ failCollections: true });
    render(<AppShell />);

    expect((await screen.findByRole("alert")).textContent).toBe(failure.message);
    useCollectionsStore.setState({ load: readyLoad(useCollectionsStore as never) });
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No open requests")).toBeDefined();
  });
});
