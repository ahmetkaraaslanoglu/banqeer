import { beforeEach, describe, expect, it } from "vitest";

import { MAX_TOASTS, toast, useToastStore } from "./toast";

describe("toast queue", () => {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] });
  });

  it("queues notifications of each kind and dismisses one", () => {
    const id = toast.error("Couldn't save", "Disk full.");
    toast.success("Saved");
    toast.info("Imported", null);
    expect(
      useToastStore.getState().toasts.map((item) => [item.kind, item.title, item.detail]),
    ).toEqual([
      ["error", "Couldn't save", "Disk full."],
      ["success", "Saved", null],
      ["info", "Imported", null],
    ]);
    useToastStore.getState().dismiss(id);
    expect(useToastStore.getState().toasts.map((item) => item.title)).toEqual([
      "Saved",
      "Imported",
    ]);
  });

  it("keeps at most the newest MAX_TOASTS", () => {
    for (let index = 0; index < MAX_TOASTS + 2; index += 1) toast.info(`n${String(index)}`);
    const titles = useToastStore.getState().toasts.map((item) => item.title);
    expect(titles).toHaveLength(MAX_TOASTS);
    expect(titles.at(-1)).toBe(`n${String(MAX_TOASTS + 1)}`);
  });
});
