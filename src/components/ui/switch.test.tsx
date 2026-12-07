import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Switch } from "./switch";

function Harness({ onChange }: { onChange: (checked: boolean) => void }) {
  const [checked, setChecked] = useState(false);
  return (
    <Switch
      aria-label="Follow redirects"
      checked={checked}
      onCheckedChange={(next) => {
        setChecked(next);
        onChange(next);
      }}
    />
  );
}

describe("Switch", () => {
  afterEach(() => {
    cleanup();
  });

  it("toggles on click and with Space or Enter", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const control = screen.getByRole("switch", { name: "Follow redirects" });
    expect(control.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(control);
    expect(control.getAttribute("aria-checked")).toBe("true");
    await userEvent.keyboard(" ");
    expect(control.getAttribute("aria-checked")).toBe("false");
    await userEvent.keyboard("{Enter}");
    expect(onChange.mock.calls.map(([value]) => value as boolean)).toEqual([true, false, true]);
  });

  it("does nothing while disabled", async () => {
    const onCheckedChange = vi.fn();
    render(<Switch aria-label="Verify" checked disabled onCheckedChange={onCheckedChange} />);
    await userEvent.click(screen.getByRole("switch", { name: "Verify" }));
    expect(onCheckedChange).not.toHaveBeenCalled();
  });
});
