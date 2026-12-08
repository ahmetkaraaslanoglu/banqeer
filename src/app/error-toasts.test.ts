import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCollectionsStore } from "@/features/collections/store";
import { useHistoryStore } from "@/features/history/store";
import { useToastStore } from "@/lib/toast";

import { watchStoreErrors } from "./error-toasts";

vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

describe("watchStoreErrors", () => {
  let stop: () => void = () => undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    useToastStore.setState({ toasts: [] });
    useCollectionsStore.setState({ error: null });
    useHistoryStore.setState({ error: null });
    stop = watchStoreErrors();
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it("turns a store error into a notification and clears it", () => {
    useCollectionsStore.setState({ error: { code: "database", message: "Disk full." } });
    vi.runAllTimers();
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
      kind: "error",
      title: "Couldn't update collections",
      detail: "Disk full.",
    });
    expect(useCollectionsStore.getState().error).toBeNull();
  });

  it("leaves errors that a dialog took over (cleared right away)", () => {
    useHistoryStore.setState({ error: { code: "io", message: "x" } });
    useHistoryStore.setState({ error: null });
    vi.runAllTimers();
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it("stops watching", () => {
    stop();
    useCollectionsStore.setState({ error: { code: "database", message: "x" } });
    vi.runAllTimers();
    expect(useToastStore.getState().toasts).toEqual([]);
  });
});
