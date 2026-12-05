import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useNavigationStore } from "@/app/navigation";
import type { StoredEnvironment } from "@/lib/ipc/schemas/environment";

import { EnvironmentPicker } from "./environment-picker";
import { useEnvironmentsStore } from "./store";

vi.mock("@/lib/ipc/commands/environments", () => ({}));

const local: StoredEnvironment = { id: "e1", name: "Local", isActive: true, variables: [] };
const prod: StoredEnvironment = { id: "e2", name: "Prod", isActive: false, variables: [] };

describe("EnvironmentPicker", () => {
  let setActive: ReturnType<typeof vi.fn<(id: string | null) => Promise<boolean>>>;

  beforeEach(() => {
    setActive = vi.fn(() => Promise.resolve(true));
    useEnvironmentsStore.setState({ environments: [local, prod], error: null, setActive });
    useNavigationStore.setState({ section: "collections", sidebarOpen: true });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the active environment, or No environment", () => {
    const { rerender } = render(<EnvironmentPicker />);
    expect(screen.getByRole("button", { name: "Environment" }).textContent).toBe("Local");
    useEnvironmentsStore.setState({ environments: [{ ...local, isActive: false }, prod] });
    rerender(<EnvironmentPicker />);
    expect(screen.getByRole("button", { name: "Environment" }).textContent).toBe("No environment");
  });

  it("lists every environment and switches", async () => {
    render(<EnvironmentPicker />);
    await userEvent.click(screen.getByRole("button", { name: "Environment" }));
    const items = screen.getAllByRole("menuitemradio");
    expect(items.map((item) => item.textContent)).toEqual(["No environment", "Local", "Prod"]);
    expect(items[1]?.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Prod" }));
    expect(setActive).toHaveBeenCalledWith("e2");
  });

  it("clears the active environment", async () => {
    render(<EnvironmentPicker />);
    await userEvent.click(screen.getByRole("button", { name: "Environment" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "No environment" }));
    expect(setActive).toHaveBeenCalledWith(null);
  });

  it("opens the Environments section", async () => {
    render(<EnvironmentPicker />);
    await userEvent.click(screen.getByRole("button", { name: "Environment" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Manage environments" }));
    expect(useNavigationStore.getState().section).toBe("environments");
  });

  it("shows the Environments section when a switch fails", async () => {
    setActive.mockResolvedValue(false);
    render(<EnvironmentPicker />);
    await userEvent.click(screen.getByRole("button", { name: "Environment" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Prod" }));
    await vi.waitFor(() => {
      expect(useNavigationStore.getState().section).toBe("environments");
    });
  });
});
