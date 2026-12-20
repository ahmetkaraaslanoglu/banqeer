import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useNavigationStore } from "@/app/navigation";
import { useCollectionsStore } from "@/features/collections/store";
import { useEnvironmentsStore } from "@/features/environments/store";
import { useExamplesStore } from "@/features/examples/store";
import { useHistoryStore } from "@/features/history/store";
import { WorkspacesPage } from "@/features/settings/pages/workspaces-page";
import { useTabsStore } from "@/features/tabs/store";
import { IpcError } from "@/lib/ipc/errors";
import type { WorkspaceList } from "@/lib/ipc/schemas/workspace";
import { useToastStore } from "@/lib/toast";

import { useWorkspacesStore } from "./store";
import { WorkspaceSwitcher } from "./workspace-switcher";

const ipc = vi.hoisted(() => ({
  listWorkspaces: vi.fn(),
  createWorkspace: vi.fn(),
  renameWorkspace: vi.fn(),
  deleteWorkspace: vi.fn(),
  switchWorkspace: vi.fn(),
}));
vi.mock("@/lib/ipc/commands/workspaces", () => ipc);
vi.mock("@/lib/ipc/commands/collections", () => ({}));
vi.mock("@/lib/ipc/commands/environments", () => ({}));
vi.mock("@/lib/ipc/commands/history", () => ({}));
vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

const stamp = "2026-12-20T10:00:00.000Z";
const work = { id: "w1", name: "Work", isDefault: true, createdAt: stamp };
const personal = { id: "w2", name: "Personal", isDefault: false, createdAt: stamp };
const list = (activeId: string, workspaces = [work, personal]): WorkspaceList => ({
  activeId,
  workspaces,
});

const loads = {
  collections: vi.fn(() => Promise.resolve()),
  environments: vi.fn(() => Promise.resolve()),
  tabs: vi.fn(() => Promise.resolve()),
  history: vi.fn(() => Promise.resolve()),
  flush: vi.fn(() => Promise.resolve()),
};

describe("workspaces", () => {
  beforeEach(() => {
    for (const mock of [...Object.values(ipc), ...Object.values(loads)]) mock.mockReset();
    for (const mock of Object.values(loads)) mock.mockResolvedValue(undefined);
    useWorkspacesStore.setState({ workspaces: [work, personal], activeId: "w1", busy: false });
    useCollectionsStore.setState({ load: loads.collections });
    useEnvironmentsStore.setState({ load: loads.environments });
    useTabsStore.setState({ load: loads.tabs, flushSession: loads.flush, executions: {} });
    useHistoryStore.setState({ load: loads.history });
    useExamplesStore.setState({ byRequest: { r1: [] } });
    useToastStore.setState({ toasts: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it("switches: saves the tabs first, then reloads the workspace's data", async () => {
    ipc.switchWorkspace.mockResolvedValueOnce(list("w2"));
    expect(await useWorkspacesStore.getState().switchTo("w2")).toBe(true);
    expect(loads.flush).toHaveBeenCalled();
    expect(loads.flush.mock.invocationCallOrder[0]).toBeLessThan(
      ipc.switchWorkspace.mock.invocationCallOrder[0] ?? 0,
    );
    for (const load of [loads.collections, loads.environments, loads.tabs, loads.history]) {
      expect(load).toHaveBeenCalled();
    }
    expect(useExamplesStore.getState().byRequest).toEqual({});
    expect(useWorkspacesStore.getState().activeId).toBe("w2");

    // Choosing the active workspace does nothing.
    await useWorkspacesStore.getState().switchTo("w2");
    expect(ipc.switchWorkspace).toHaveBeenCalledTimes(1);
  });

  it("renames without reloading and reports failures", async () => {
    ipc.renameWorkspace.mockResolvedValueOnce(list("w1", [{ ...work, name: "Office" }, personal]));
    expect(await useWorkspacesStore.getState().rename("w1", "Office")).toBe(true);
    expect(loads.collections).not.toHaveBeenCalled();
    expect(useWorkspacesStore.getState().workspaces[0]?.name).toBe("Office");

    ipc.createWorkspace.mockRejectedValueOnce(
      new IpcError({ code: "validation", message: "A workspace with this name already exists." }),
    );
    expect(await useWorkspacesStore.getState().create("work")).toBe(false);
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
      kind: "error",
      detail: "A workspace with this name already exists.",
    });
  });

  it("the switcher lists, switches, creates, and opens the settings", async () => {
    ipc.switchWorkspace.mockResolvedValueOnce(list("w2"));
    render(<WorkspaceSwitcher />);
    await userEvent.click(screen.getByRole("button", { name: "Workspace: Work" }));
    const menu = await screen.findByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Work", "Personal", "New workspace…", "Manage workspaces…"]);
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Personal" }));
    expect(ipc.switchWorkspace).toHaveBeenCalledWith("w2");

    ipc.createWorkspace.mockResolvedValueOnce(
      list("w3", [work, personal, { id: "w3", name: "Side", isDefault: false, createdAt: stamp }]),
    );
    await userEvent.click(screen.getByRole("button", { name: /Workspace:/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "New workspace…" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Workspace name" }), "Side{Enter}");
    expect(ipc.createWorkspace).toHaveBeenCalledWith("Side");
    expect(await screen.findByRole("button", { name: "Workspace: Side" })).toBeDefined();

    await userEvent.click(screen.getByRole("button", { name: "Workspace: Side" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Manage workspaces…" }));
    expect(useNavigationStore.getState().settingsPage).toBe("workspaces");
  });

  it("the settings page renames and deletes after confirmation", async () => {
    render(<WorkspacesPage />);
    expect(screen.queryByRole("button", { name: "Delete Work" })).toBeNull();

    ipc.renameWorkspace.mockResolvedValueOnce(list("w1", [work, { ...personal, name: "Home" }]));
    await userEvent.click(screen.getByRole("button", { name: "Rename Personal" }));
    const field = screen.getByRole("textbox", { name: "Workspace name" });
    await userEvent.clear(field);
    await userEvent.type(field, "Home{Enter}");
    expect(ipc.renameWorkspace).toHaveBeenCalledWith("w2", "Home");

    ipc.deleteWorkspace.mockResolvedValueOnce(list("w1", [work]));
    await userEvent.click(await screen.findByRole("button", { name: "Delete Home" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("cannot be undone");
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete workspace" }));
    expect(ipc.deleteWorkspace).toHaveBeenCalledWith("w2");
  });
});
