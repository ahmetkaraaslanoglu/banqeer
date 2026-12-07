import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Moon, Sun } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SelectMenu } from "./select-menu";

const options = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
] as const;

describe("SelectMenu", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows the current choice and changes it from the menu", async () => {
    const onChange = vi.fn();
    render(<SelectMenu label="Theme" value="light" options={options} onChange={onChange} />);
    const button = screen.getByRole("button", { name: "Theme" });
    expect(button.textContent).toBe("Light");
    expect(button.querySelector("svg")).not.toBeNull();
    await userEvent.click(button);
    expect(screen.getByRole("menuitemradio", { name: "Light" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Dark" }));
    expect(onChange).toHaveBeenCalledWith("dark");
  });

  it("can be disabled", () => {
    render(
      <SelectMenu label="Theme" value="light" options={options} onChange={vi.fn()} disabled />,
    );
    expect(screen.getByRole("button", { name: "Theme" })).toHaveProperty("disabled", true);
  });
});
