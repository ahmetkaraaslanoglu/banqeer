import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  Environment,
  EnvironmentGroup,
  StoredEnvironment,
  StoredEnvironmentGroup,
} from "@/lib/ipc/schemas/environment";

import { EnvironmentList } from "./environment-list";
import { useEnvironmentsStore } from "./store";

vi.mock("@/lib/ipc/commands/environments", () => ({}));

const buca: StoredEnvironmentGroup = {
  id: "g1",
  name: "Buca Belediyesi",
  variables: [{ id: "gv1", key: "baseUrl", value: "u", isSecret: false, enabled: true }],
};
const abb: StoredEnvironmentGroup = { id: "g2", name: "ABB", variables: [] };

const bucaAdmin: StoredEnvironment = {
  id: "e1",
  groupId: "g1",
  name: "Admin",
  isActive: true,
  variables: [
    { id: "v1", key: "token", value: "t", isSecret: true, enabled: true },
    { id: "v2", key: "user", value: "u", isSecret: false, enabled: true },
  ],
};
const bucaUser: StoredEnvironment = {
  id: "e2",
  groupId: "g1",
  name: "User 1",
  isActive: false,
  variables: [],
};
const abbAdmin: StoredEnvironment = {
  id: "e3",
  groupId: "g2",
  name: "Admin",
  isActive: false,
  variables: [],
};
const local: StoredEnvironment = {
  id: "e4",
  groupId: null,
  name: "Local",
  isActive: false,
  variables: [],
};

function stub(environments: StoredEnvironment[], groups: StoredEnvironmentGroup[]) {
  const save = vi.fn((environment: Environment) => {
    const stored = { ...environment, id: environment.id ?? "new" };
    useEnvironmentsStore.setState((state) => ({
      environments: [...state.environments.filter((e) => e.id !== stored.id), stored],
    }));
    return Promise.resolve(stored);
  });
  const saveGroup = vi.fn((group: EnvironmentGroup) => {
    const stored = { ...group, id: group.id ?? "new-group" };
    useEnvironmentsStore.setState((state) => ({
      groups: [...state.groups.filter((g) => g.id !== stored.id), stored],
    }));
    return Promise.resolve(stored);
  });
  const remove = vi.fn(() => Promise.resolve(true));
  const removeGroup = vi.fn(() => Promise.resolve(true));
  const setActive = vi.fn(() => Promise.resolve(true));
  useEnvironmentsStore.setState({
    environments,
    groups,
    error: null,
    saving: false,
    save,
    saveGroup,
    remove,
    removeGroup,
    setActive,
  });
  return { save, saveGroup, remove, removeGroup, setActive };
}

function stubAll() {
  return stub([bucaAdmin, bucaUser, abbAdmin, local], [buca, abb]);
}

function treeItems() {
  return within(screen.getByRole("tree", { name: "Environments" }))
    .getAllByRole("treeitem")
    .map(
      (item) => `${item.getAttribute("aria-level") ?? ""}:${item.getAttribute("aria-label") ?? ""}`,
    );
}

function group(name: string) {
  return screen.getByRole("treeitem", { name });
}

async function openGroupMenu(name: string) {
  await userEvent.click(within(group(name)).getByRole("button", { name: `${name} actions` }));
}

async function openEnvironmentMenu(groupName: string | null, name: string) {
  const row = groupName
    ? within(group(groupName).parentElement as HTMLElement).getByRole("treeitem", { name })
    : screen.getByRole("treeitem", { name });
  await userEvent.click(within(row).getByRole("button", { name: `${name} actions` }));
}

async function add(item: "New environment" | "New group") {
  await userEvent.click(screen.getByRole("button", { name: "Add" }));
  await userEvent.click(screen.getByRole("menuitem", { name: item }));
}

describe("EnvironmentList", () => {
  beforeEach(() => {
    stubAll();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the empty state with both create buttons", async () => {
    const { save, saveGroup } = stub([], []);
    render(<EnvironmentList />);
    expect(screen.getByText("No environments yet.")).toBeDefined();
    await userEvent.click(screen.getByRole("button", { name: "New group" }));
    expect(saveGroup).toHaveBeenCalledWith({ id: null, name: "New group", variables: [] });
    expect(await screen.findByRole("dialog", { name: "Edit group" })).toBeDefined();
    await userEvent.keyboard("{Escape}");
    expect(save).not.toHaveBeenCalled();
  });

  it("lists groups collapsed with counts, then ungrouped environments", () => {
    render(<EnvironmentList />);
    expect(treeItems()).toEqual(["1:Buca Belediyesi", "1:ABB", "1:Local"]);
    expect(group("Buca Belediyesi").getAttribute("aria-expanded")).toBe("false");
    expect(group("Buca Belediyesi").textContent).toContain("2");
  });

  it("expands and collapses a group and marks the active environment", async () => {
    render(<EnvironmentList />);
    await userEvent.click(group("Buca Belediyesi"));
    expect(treeItems()).toEqual(["1:Buca Belediyesi", "2:Admin", "2:User 1", "1:ABB", "1:Local"]);
    const admin = screen.getByRole("treeitem", { name: "Admin" });
    expect(admin.getAttribute("aria-selected")).toBe("true");
    expect(within(admin).getByRole("img", { name: "Active" })).toBeDefined();
    fireEvent.keyDown(group("Buca Belediyesi"), { key: "Enter" });
    expect(treeItems()).toEqual(["1:Buca Belediyesi", "1:ABB", "1:Local"]);
  });

  it("filters by group or environment name, expanding groups", async () => {
    render(<EnvironmentList />);
    const filter = screen.getByRole("textbox", { name: "Filter environments" });
    await userEvent.type(filter, "buca");
    expect(treeItems()).toEqual(["1:Buca Belediyesi", "2:Admin", "2:User 1"]);
    await userEvent.clear(filter);
    await userEvent.type(filter, "admin");
    expect(treeItems()).toEqual(["1:Buca Belediyesi", "2:Admin", "1:ABB", "2:Admin"]);
    await userEvent.type(filter, "zzz");
    expect(screen.getByText("No matches.")).toBeDefined();
    await userEvent.keyboard("{Escape}");
    expect(treeItems()).toEqual(["1:Buca Belediyesi", "1:ABB", "1:Local"]);
  });

  it("creates an ungrouped environment with the first free name and opens it", async () => {
    const { save } = stub([{ ...local, name: "New environment" }], [buca]);
    render(<EnvironmentList />);
    await add("New environment");
    expect(save).toHaveBeenCalledWith({
      id: null,
      groupId: null,
      name: "New environment 2",
      isActive: false,
      variables: [],
    });
    expect(await screen.findByRole("dialog", { name: "Edit environment" })).toBeDefined();
  });

  it("creates a group from the add menu", async () => {
    const { saveGroup } = stubAll();
    render(<EnvironmentList />);
    await add("New group");
    expect(saveGroup).toHaveBeenCalledWith({ id: null, name: "New group", variables: [] });
  });

  it("creates an environment inside a group, named within that group", async () => {
    const { save } = stubAll();
    render(<EnvironmentList />);
    await openGroupMenu("ABB");
    await userEvent.click(screen.getByRole("menuitem", { name: "New environment" }));
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ groupId: "g2", name: "New environment" }),
    );
    // The editor opens and the group is expanded to show the new environment.
    expect(await screen.findByRole("dialog", { name: "Edit environment" })).toBeDefined();
    expect(
      screen.getByRole("treeitem", { name: "ABB", hidden: true }).getAttribute("aria-expanded"),
    ).toBe("true");
  });

  it("opens the group editor from the group menu", async () => {
    render(<EnvironmentList />);
    await openGroupMenu("Buca Belediyesi");
    await userEvent.click(screen.getByRole("menuitem", { name: "Edit group" }));
    const dialog = screen.getByRole("dialog", { name: "Edit group" });
    expect(within(dialog).getByLabelText("Name")).toHaveProperty("value", "Buca Belediyesi");
  });

  it("deletes a group after confirming with its environment count", async () => {
    const { removeGroup } = stubAll();
    render(<EnvironmentList />);
    await openGroupMenu("Buca Belediyesi");
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(
      screen.getByRole("alertdialog", { name: "Delete Buca Belediyesi?" }).textContent,
    ).toContain("Its 2 environments and their variables are deleted too.");
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(removeGroup).toHaveBeenCalledWith("g1");
  });

  it("duplicates an environment within its group", async () => {
    const { save } = stubAll();
    render(<EnvironmentList />);
    await userEvent.click(group("Buca Belediyesi"));
    await openEnvironmentMenu("Buca Belediyesi", "Admin");
    await userEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    expect(save).toHaveBeenCalledWith({
      id: null,
      groupId: "g1",
      name: "Admin Copy",
      isActive: false,
      variables: bucaAdmin.variables.map((variable) => ({ ...variable, id: null })),
    });
  });

  it("sets active, deactivates, and deletes environments", async () => {
    const { setActive, remove } = stubAll();
    render(<EnvironmentList />);
    await openEnvironmentMenu(null, "Local");
    await userEvent.click(screen.getByRole("menuitem", { name: "Set active" }));
    expect(setActive).toHaveBeenCalledWith("e4");

    await userEvent.click(group("Buca Belediyesi"));
    await openEnvironmentMenu("Buca Belediyesi", "Admin");
    await userEvent.click(screen.getByRole("menuitem", { name: "Deactivate" }));
    expect(setActive).toHaveBeenCalledWith(null);

    await openEnvironmentMenu(null, "Local");
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(screen.getByRole("alertdialog", { name: "Delete Local?" }).textContent).toContain(
      "Its variables are deleted too.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(remove).not.toHaveBeenCalled();
    await openEnvironmentMenu(null, "Local");
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(remove).toHaveBeenCalledWith("e4");
  });

  it("moves an environment to a group", async () => {
    const { save } = stubAll();
    render(<EnvironmentList />);
    await openEnvironmentMenu(null, "Local");
    await userEvent.click(screen.getByRole("menuitem", { name: "Move to…" }));
    const dialog = screen.getByRole("dialog", { name: "Move Local" });
    const options = within(dialog).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "No group",
      "Buca Belediyesi",
      "ABB",
    ]);
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
    await userEvent.click(within(dialog).getByRole("option", { name: "ABB" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Move" }));
    expect(save).toHaveBeenCalledWith({ ...local, groupId: "g2" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the move dialog open with the error on a name conflict", async () => {
    const { save } = stubAll();
    save.mockImplementation(() => {
      useEnvironmentsStore.setState({
        error: { code: "conflict", message: "An environment with this name already exists." },
      });
      return Promise.resolve(null as unknown as StoredEnvironment);
    });
    render(<EnvironmentList />);
    await openEnvironmentMenu(null, "Local");
    await userEvent.click(screen.getByRole("menuitem", { name: "Move to…" }));
    const dialog = screen.getByRole("dialog", { name: "Move Local" });
    await userEvent.click(within(dialog).getByRole("option", { name: "ABB" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Move" }));
    expect(within(dialog).getByRole("alert").textContent).toBe(
      "An environment with this name already exists.",
    );
    expect(useEnvironmentsStore.getState().error).toBeNull();
  });

  it("opens the same menu on right-click", () => {
    render(<EnvironmentList />);
    fireEvent.contextMenu(screen.getByRole("treeitem", { name: "Local" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Edit",
      "Set active",
      "Duplicate",
      "Move to…",
      "Delete",
    ]);
  });

  it("shows the store error", () => {
    useEnvironmentsStore.setState({ error: { code: "database", message: "Disk full." } });
    render(<EnvironmentList />);
    expect(screen.getByRole("alert").textContent).toBe("Disk full.");
  });

  it("does not open the editor when a row menu item is clicked", async () => {
    render(<EnvironmentList />);
    await openEnvironmentMenu(null, "Local");
    await userEvent.click(screen.getByRole("menuitem", { name: "Set active" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await openGroupMenu("ABB");
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    // The group did not toggle either.
    expect(
      screen.getByRole("treeitem", { name: "ABB", hidden: true }).getAttribute("aria-expanded"),
    ).toBe("false");
  });
});
