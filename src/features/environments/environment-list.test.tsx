import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Environment, StoredEnvironment } from "@/lib/ipc/schemas/environment";

import { EnvironmentList } from "./environment-list";
import { useEnvironmentsStore } from "./store";

vi.mock("@/lib/ipc/commands/environments", () => ({}));

const local: StoredEnvironment = {
  id: "e1",
  name: "Local",
  isActive: true,
  variables: [
    { id: "v1", key: "baseUrl", value: "https://httpbin.org", isSecret: false, enabled: true },
    { id: "v2", key: "token", value: "t", isSecret: true, enabled: true },
  ],
};
const prod: StoredEnvironment = { id: "e2", name: "Prod", isActive: false, variables: [] };

function stub(environments: StoredEnvironment[]) {
  const save = vi.fn((environment: Environment) => {
    const stored = { ...environment, id: environment.id ?? "new" };
    useEnvironmentsStore.setState((state) => ({
      environments: [...state.environments.filter((e) => e.id !== stored.id), stored],
    }));
    return Promise.resolve(stored);
  });
  const remove = vi.fn(() => Promise.resolve(true));
  const setActive = vi.fn(() => Promise.resolve(true));
  useEnvironmentsStore.setState({
    environments,
    error: null,
    saving: false,
    save,
    remove,
    setActive,
  });
  return { save, remove, setActive };
}

async function openMenu(name: string) {
  await userEvent.click(screen.getByRole("button", { name: `${name} actions` }));
}

describe("EnvironmentList", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    stub([local, prod]);
  });

  it("shows the empty state and creates the first environment", async () => {
    const { save } = stub([]);
    render(<EnvironmentList />);
    expect(screen.getByText("No environments yet.")).toBeDefined();
    // The header "+" comes first.
    await userEvent.click(
      screen.getAllByRole("button", { name: "New environment" })[0] as HTMLElement,
    );
    expect(save).toHaveBeenCalledWith({
      id: null,
      name: "New environment",
      isActive: false,
      variables: [],
    });
    expect(await screen.findByRole("dialog", { name: "Edit environment" })).toBeDefined();
  });

  it("lists environments with the active one marked and variable counts", () => {
    render(<EnvironmentList />);
    const rows = within(screen.getByRole("list", { name: "Environments" })).getAllByRole(
      "listitem",
    );
    expect(rows.map((row) => row.textContent)).toEqual(["Local2", "Prod0"]);
    expect(within(rows[0] as HTMLElement).getByRole("img", { name: "Active" })).toBeDefined();
    expect(within(rows[1] as HTMLElement).queryByRole("img")).toBeNull();
  });

  it("names a new environment with the first free name", async () => {
    const { save } = stub([{ ...prod, name: "New environment" }]);
    render(<EnvironmentList />);
    // The header "+" comes first.
    await userEvent.click(
      screen.getAllByRole("button", { name: "New environment" })[0] as HTMLElement,
    );
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: "New environment 2" }));
  });

  it("opens the editor when a row is clicked", async () => {
    render(<EnvironmentList />);
    await userEvent.click(screen.getByRole("button", { name: "Prod" }));
    const dialog = screen.getByRole("dialog", { name: "Edit environment" });
    expect(within(dialog).getByLabelText("Name")).toHaveProperty("value", "Prod");
  });

  it("duplicates with copied variables and no ids", async () => {
    const { save } = stub([local, prod]);
    render(<EnvironmentList />);
    await openMenu("Local");
    await userEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    expect(save).toHaveBeenCalledWith({
      id: null,
      name: "Local Copy",
      isActive: false,
      variables: local.variables.map((variable) => ({ ...variable, id: null })),
    });
  });

  it("sets active or deactivates", async () => {
    const { setActive } = stub([local, prod]);
    render(<EnvironmentList />);
    await openMenu("Prod");
    await userEvent.click(screen.getByRole("menuitem", { name: "Set active" }));
    expect(setActive).toHaveBeenCalledWith("e2");
    await openMenu("Local");
    await userEvent.click(screen.getByRole("menuitem", { name: "Deactivate" }));
    expect(setActive).toHaveBeenCalledWith(null);
  });

  it("deletes after confirmation; Cancel keeps it", async () => {
    const { remove } = stub([local, prod]);
    render(<EnvironmentList />);
    await openMenu("Prod");
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(screen.getByRole("alertdialog", { name: "Delete Prod?" }).textContent).toContain(
      "Its variables are deleted too.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(remove).not.toHaveBeenCalled();

    await openMenu("Prod");
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(remove).toHaveBeenCalledWith("e2");
  });

  it("opens the same menu on right-click", () => {
    render(<EnvironmentList />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "Prod" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Edit",
      "Set active",
      "Duplicate",
      "Delete",
    ]);
  });

  it("shows the store error", () => {
    useEnvironmentsStore.setState({ error: { code: "database", message: "Disk full." } });
    render(<EnvironmentList />);
    expect(screen.getByRole("alert").textContent).toBe("Disk full.");
  });
});
