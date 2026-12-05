import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useTabsStore } from "@/features/tabs/store";
import type { HistoryEntrySummary } from "@/lib/ipc/schemas/history";

import { HistoryList } from "./history-list";
import { useHistoryStore } from "./store";

vi.mock("@/lib/ipc/commands/history", () => ({}));
vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

function entry(
  id: string,
  createdAt: Date,
  overrides: Partial<HistoryEntrySummary> = {},
): HistoryEntrySummary {
  return {
    id,
    method: "GET",
    url: `https://api.example.com/${id}`,
    statusCode: 200,
    durationMs: 120,
    errorCode: null,
    createdAt: createdAt.toISOString(),
    ...overrides,
  };
}

const now = new Date();
const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 30);
const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0);

const entries = [
  entry("users", today, { statusCode: 404 }),
  entry("login", today, {
    method: "POST",
    statusCode: null,
    durationMs: null,
    errorCode: "network",
  }),
  entry("orders", yesterday),
];

const store = {
  load: vi.fn(() => Promise.resolve()),
  loadMore: vi.fn(() => Promise.resolve()),
  remove: vi.fn(() => Promise.resolve(true)),
  clear: vi.fn(() => Promise.resolve(true)),
};
const tabs = {
  openHistoryEntry: vi.fn(() => Promise.resolve("t1")),
  replayHistoryEntry: vi.fn(() => Promise.resolve("t1")),
};

function setHistory(state: Partial<ReturnType<typeof useHistoryStore.getState>>) {
  useHistoryStore.setState({
    entries,
    status: "ready",
    hasMore: false,
    loadingMore: false,
    error: null,
    ...store,
    ...state,
  });
}

function rowLabels() {
  return screen.getAllByRole("listitem").map((row) => row.getAttribute("aria-label"));
}

async function openMenu(label: string) {
  await userEvent.click(screen.getByRole("button", { name: `${label} actions` }));
}

describe("HistoryList", () => {
  beforeEach(() => {
    for (const mock of [...Object.values(store), ...Object.values(tabs)]) mock.mockClear();
    useTabsStore.setState(tabs);
    setHistory({});
  });

  afterEach(() => {
    cleanup();
  });

  it("loads the first page when shown and the store is idle", () => {
    setHistory({ entries: [], status: "idle" });
    render(<HistoryList />);
    expect(store.load).toHaveBeenCalledTimes(1);
  });

  it("does not reload a loaded store", () => {
    render(<HistoryList />);
    expect(store.load).not.toHaveBeenCalled();
  });

  it("shows the empty state", () => {
    setHistory({ entries: [] });
    render(<HistoryList />);
    expect(screen.getByText("No requests sent yet.")).toBeDefined();
    expect(screen.getByRole("button", { name: "Clear history" })).toHaveProperty("disabled", true);
  });

  it("groups rows by day with method, URL without scheme, and status", () => {
    render(<HistoryList />);
    const todayList = screen.getByRole("list", { name: "Today" });
    expect(
      within(todayList)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual(["GETapi.example.com/users404", "POSTapi.example.com/loginError"]);
    expect(
      within(screen.getByRole("list", { name: "Yesterday" })).getAllByRole("listitem"),
    ).toHaveLength(1);
  });

  it("filters by URL or method and shows no matches", async () => {
    render(<HistoryList />);
    const filter = screen.getByRole("textbox", { name: "Filter history" });
    await userEvent.type(filter, "post");
    expect(rowLabels()).toEqual(["POST https://api.example.com/login"]);
    await userEvent.clear(filter);
    await userEvent.type(filter, "orders");
    expect(rowLabels()).toEqual(["GET https://api.example.com/orders"]);
    await userEvent.type(filter, "zzz");
    expect(screen.getByText("No matches.")).toBeDefined();
  });

  it("opens an entry on click and with Enter", async () => {
    render(<HistoryList />);
    await userEvent.click(
      screen.getByRole("listitem", { name: "GET https://api.example.com/users" }),
    );
    expect(tabs.openHistoryEntry).toHaveBeenCalledWith("users");
    fireEvent.keyDown(
      screen.getByRole("listitem", { name: "GET https://api.example.com/orders" }),
      {
        key: "Enter",
      },
    );
    expect(tabs.openHistoryEntry).toHaveBeenCalledWith("orders");
  });

  it("opens, replays, and deletes from the menu without opening the row", async () => {
    render(<HistoryList />);
    const label = "GET https://api.example.com/users";
    await openMenu(label);
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Open in new tab",
      "Replay",
      "Delete",
    ]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Replay" }));
    expect(tabs.replayHistoryEntry).toHaveBeenCalledWith("users");
    expect(tabs.openHistoryEntry).not.toHaveBeenCalled();

    await openMenu(label);
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(store.remove).toHaveBeenCalledWith("users");

    fireEvent.contextMenu(screen.getByRole("listitem", { name: label }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Open in new tab" }));
    expect(tabs.openHistoryEntry).toHaveBeenCalledWith("users");
  });

  it("loads more when there are older entries", async () => {
    setHistory({ hasMore: true });
    const { rerender } = render(<HistoryList />);
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(store.loadMore).toHaveBeenCalled();
    setHistory({ hasMore: true, loadingMore: true });
    rerender(<HistoryList />);
    expect(screen.getByRole("button", { name: "Loading…" })).toHaveProperty("disabled", true);
  });

  it("clears after confirmation; Cancel keeps it", async () => {
    render(<HistoryList />);
    await userEvent.click(screen.getByRole("button", { name: "Clear history" }));
    expect(screen.getByRole("alertdialog", { name: "Clear history?" })).toBeDefined();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(store.clear).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Clear history" }));
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Clear history" }),
    );
    expect(store.clear).toHaveBeenCalled();
  });

  it("shows the store error", () => {
    setHistory({ error: { code: "database", message: "A database error occurred." } });
    render(<HistoryList />);
    expect(screen.getByRole("alert").textContent).toBe("A database error occurred.");
  });
});
