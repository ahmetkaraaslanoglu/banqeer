import { act, cleanup, render, screen, within } from "@testing-library/react";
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
    useNavigationStore.setState({
      section: "collections",
      sidebarOpen: true,
      mainView: "tabs",
      settingsPage: "general",
    });
    getAppInfoMock.mockReset();
    getAppInfoMock.mockResolvedValue({ name: "banqeer", version: "1.0.0" });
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
    expect(screen.queryByTestId("app-info")).toBeNull();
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
    // The keys are shown in boxes.
    expect(screen.getByText("Save").nextElementSibling?.querySelectorAll("kbd")).toHaveLength(2);
  });

  it("lists settings pages in the sidebar and shows the page in the main area", async () => {
    stubStores();
    useSettingsStore.setState({
      settings: { timeoutMs: 0, followRedirects: true, verifyTls: true },
    });
    render(<AppShell />);
    await userEvent.click(await screen.findByRole("button", { name: "Settings" }));

    const nav = screen.getByRole("navigation", { name: "Settings pages" });
    expect(
      within(nav)
        .getAllByRole("button")
        .map((item) => item.textContent),
    ).toEqual([
      "General",
      "Editor",
      "Appearance",
      "Workspaces",
      "Data",
      "Import & export",
      "Shortcuts",
      "About",
    ]);
    const main = screen.getByRole("region", { name: "Settings" });
    expect(within(main).getByRole("heading", { level: 1 }).textContent).toBe("General");
    expect(within(main).getByRole("switch", { name: "Verify TLS certificates" })).toBeDefined();
    expect(within(nav).getByRole("button", { name: "General" }).getAttribute("aria-current")).toBe(
      "page",
    );

    await userEvent.click(within(nav).getByRole("button", { name: "Appearance" }));
    expect(screen.getByRole("button", { name: "Theme" })).toBeDefined();
    await userEvent.click(within(nav).getByRole("button", { name: "Shortcuts" }));
    const save = screen.getByRole("group", { name: "Save the request" });
    expect([...save.querySelectorAll("kbd")].map((key) => key.textContent)).toHaveLength(2);
    await userEvent.click(within(nav).getByRole("button", { name: "About" }));
    expect(screen.getByText(/Your data stays on this device/)).toBeDefined();
  });

  it("hides the request tabs while Settings is open and shows them in other sections", async () => {
    stubStores();
    render(<AppShell />);
    await userEvent.click(await screen.findByRole("button", { name: "New tab" }));
    expect(screen.getByRole("textbox", { name: "URL" })).toBeDefined();

    await userEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("region", { name: "Settings" })).toBeDefined();
    // No tabs and no "+" to open a request from here.
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("button", { name: "New tab" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "URL" })).toBeNull();

    // Opening Settings again starts at General.
    const nav = screen.getByRole("navigation", { name: "Settings pages" });
    await userEvent.click(within(nav).getByRole("button", { name: "About" }));
    await userEvent.click(screen.getByRole("button", { name: "History" }));
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
    expect(screen.getByRole("textbox", { name: "URL" })).toBeDefined();
    await userEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(
      within(screen.getByRole("region", { name: "Settings" })).getByRole("heading", { level: 1 })
        .textContent,
    ).toBe("General");

    for (const section of ["Collections", "Environments", "History"]) {
      await userEvent.click(screen.getByRole("button", { name: "Settings" }));
      await userEvent.click(screen.getByRole("button", { name: section }));
      expect(screen.getByRole("tablist", { name: "Open requests" })).toBeDefined();
    }
  });

  it("shows the TLS warning under the tab bar while verification is off", async () => {
    stubStores();
    useSettingsStore.setState({
      settings: { timeoutMs: 0, followRedirects: true, verifyTls: false },
    });
    render(<AppShell />);
    expect(await screen.findByText("TLS certificate verification is off.")).toBeDefined();
    useSettingsStore.setState({
      settings: { timeoutMs: 0, followRedirects: true, verifyTls: true },
    });
    await vi.waitFor(() => {
      expect(screen.queryByText("TLS certificate verification is off.")).toBeNull();
    });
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

    expect((await screen.findByRole("alert")).textContent).toContain(failure.message);
    useCollectionsStore.setState({ load: readyLoad(useCollectionsStore as never) });
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No open requests")).toBeDefined();
  });
});
