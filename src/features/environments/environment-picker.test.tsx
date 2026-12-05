import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useNavigationStore } from "@/app/navigation";
import type { StoredEnvironment, StoredEnvironmentGroup } from "@/lib/ipc/schemas/environment";

import { EnvironmentPicker } from "./environment-picker";
import { useEnvironmentsStore } from "./store";

vi.mock("@/lib/ipc/commands/environments", () => ({}));

const buca: StoredEnvironmentGroup = { id: "g1", name: "Buca", variables: [] };
const abb: StoredEnvironmentGroup = { id: "g2", name: "ABB", variables: [] };
const empty: StoredEnvironmentGroup = { id: "g3", name: "Empty", variables: [] };

function env(id: string, name: string, groupId: string | null, isActive = false) {
  return { id, groupId, name, isActive, variables: [] } satisfies StoredEnvironment;
}

const bucaAdmin = env("e1", "Admin", "g1", true);
const bucaUser = env("e2", "User", "g1");
const abbAdmin = env("e3", "Admin", "g2");
const local = env("e4", "Local", null);

function button() {
  return screen.getByRole("button", { name: "Environment" });
}

function optionTexts() {
  return screen.getAllByRole("option").map((option) => option.textContent);
}

function highlighted() {
  return document.querySelector("[role=option][data-highlighted]")?.textContent;
}

describe("EnvironmentPicker", () => {
  let setActive: ReturnType<typeof vi.fn<(id: string | null) => Promise<boolean>>>;

  beforeEach(() => {
    setActive = vi.fn(() => Promise.resolve(true));
    useEnvironmentsStore.setState({
      environments: [bucaAdmin, bucaUser, abbAdmin, local],
      groups: [buca, abb, empty],
      error: null,
      setActive,
    });
    useNavigationStore.setState({ section: "collections", sidebarOpen: true });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the active environment with its group, or a plain name, or none", () => {
    const { rerender } = render(<EnvironmentPicker />);
    expect(button().textContent).toBe("Buca / Admin");
    useEnvironmentsStore.setState({
      environments: [
        { ...bucaAdmin, isActive: false },
        { ...local, isActive: true },
      ],
    });
    rerender(<EnvironmentPicker />);
    expect(button().textContent).toBe("Local");
    useEnvironmentsStore.setState({ environments: [{ ...local, isActive: false }] });
    rerender(<EnvironmentPicker />);
    expect(button().textContent).toBe("No environment");
  });

  it("lists options under group headings with the active one selected", async () => {
    render(<EnvironmentPicker />);
    await userEvent.click(button());
    const listbox = screen.getByRole("listbox", { name: "Environments" });
    expect(optionTexts()).toEqual(["No environment", "Admin", "User", "Admin", "Local"]);
    expect(within(listbox).getByRole("group", { name: "Buca" })).toBeDefined();
    expect(within(listbox).getByRole("group", { name: "No group" })).toBeDefined();
    expect(within(listbox).queryByRole("group", { name: "Empty" })).toBeNull();
    const selected = screen.getAllByRole("option", { selected: true });
    expect(selected.map((option) => option.textContent)).toEqual(["Admin"]);
    // Search has focus; the active environment is highlighted.
    expect(document.activeElement).toBe(
      screen.getByRole("combobox", { name: "Search environments" }),
    );
    expect(highlighted()).toBe("Admin");
  });

  it("switches by clicking an option", async () => {
    render(<EnvironmentPicker />);
    await userEvent.click(button());
    const abbGroup = screen.getByRole("group", { name: "ABB" });
    await userEvent.click(within(abbGroup).getByRole("option", { name: "Admin" }));
    expect(setActive).toHaveBeenCalledWith("e3");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("searches by group or environment name and picks with the keyboard", async () => {
    render(<EnvironmentPicker />);
    await userEvent.click(button());
    await userEvent.keyboard("abb");
    expect(optionTexts()).toEqual(["Admin"]);
    expect(screen.getByRole("group", { name: "ABB" })).toBeDefined();

    await userEvent.clear(screen.getByRole("combobox"));
    await userEvent.keyboard("u");
    // "Buca" matches as a group; "User" and "Buca"'s environments stay.
    expect(optionTexts()).toEqual(["Admin", "User"]);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(setActive).toHaveBeenCalledWith("e2");
  });

  it("clears the active environment", async () => {
    render(<EnvironmentPicker />);
    await userEvent.click(button());
    await userEvent.click(screen.getByRole("option", { name: "No environment" }));
    expect(setActive).toHaveBeenCalledWith(null);
  });

  it("shows no matches", async () => {
    render(<EnvironmentPicker />);
    await userEvent.click(button());
    await userEvent.keyboard("zzz");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText("No matches.")).toBeDefined();
  });

  it("opens the Environments section", async () => {
    render(<EnvironmentPicker />);
    await userEvent.click(button());
    await userEvent.click(screen.getByRole("button", { name: "Manage environments" }));
    expect(useNavigationStore.getState().section).toBe("environments");
  });

  it("shows the Environments section when a switch fails", async () => {
    setActive.mockResolvedValue(false);
    render(<EnvironmentPicker />);
    await userEvent.click(button());
    await userEvent.click(screen.getByRole("option", { name: "Local" }));
    await vi.waitFor(() => {
      expect(useNavigationStore.getState().section).toBe("environments");
    });
  });
});
