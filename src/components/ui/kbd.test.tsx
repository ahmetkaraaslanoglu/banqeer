import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { KeyCombo } from "./kbd";

describe("KeyCombo", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows each key in its own box and names the combination", () => {
    render(<KeyCombo keys={["⌘", "S"]} />);
    const combo = screen.getByLabelText("⌘ + S");
    expect([...combo.querySelectorAll("kbd")].map((key) => key.textContent)).toEqual(["⌘", "S"]);
  });
});
