import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useEnvironmentsStore } from "@/features/environments/store";
import { UrlBar } from "@/features/request-editor/url-bar";
import { useTabsStore, type Tab } from "@/features/tabs/store";
import type { StoredEnvironment } from "@/lib/ipc/schemas/environment";
import { createEmptyDraft } from "@/lib/ipc/schemas/request";
import { useToastStore } from "@/lib/toast";

import { CurlImportDialog } from "./curl-import-dialog";
import { useImportExportState } from "./import-export-state";

vi.mock("@/lib/ipc/commands/tabs", () => ({ loadTabs: vi.fn(), saveTabs: vi.fn() }));

const tab: Tab = {
  id: "t1",
  requestId: null,
  collectionId: null,
  folderId: null,
  title: "Untitled request",
  draft: {
    ...createEmptyDraft(),
    url: "https://api.test/me",
    auth: { type: "bearer", token: "{{token}}" },
  },
  savedDraft: null,
};

const env: StoredEnvironment = {
  id: "e1",
  groupId: null,
  name: "Local",
  isActive: true,
  variables: [{ id: "v1", key: "token", value: "s3cr3t", isSecret: true, enabled: true }],
};

const store = {
  applyCurl: vi.fn<(id: string, command: string) => Promise<{ warnings: string[] } | null>>(),
  openFromCurl: vi.fn<(command: string) => Promise<{ tabId: string; warnings: string[] } | null>>(),
  exportTabAsCurl: vi.fn<(id: string, resolve: boolean) => Promise<string | null>>(),
};
const writeText = vi.fn<(text: string) => Promise<void>>();

const lastToast = () => useToastStore.getState().toasts.at(-1);

function ConnectedUrlBar() {
  const current = useTabsStore((state) => state.tabs[0]);
  return current ? <UrlBar tab={current} /> : null;
}

function paste(text: string) {
  const input = screen.getByRole("textbox", { name: "URL" });
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.assign(event, { clipboardData: { getData: () => text } });
  fireEvent(input, event);
  return event;
}

describe("cURL in the UI", () => {
  beforeEach(() => {
    for (const mock of [...Object.values(store), writeText]) mock.mockReset();
    writeText.mockResolvedValue(undefined);
    store.exportTabAsCurl.mockResolvedValue(null);
    Object.assign(navigator, { clipboard: { writeText } });
    useTabsStore.setState({
      tabs: [tab],
      activeTabId: "t1",
      executions: {},
      error: null,
      ...store,
    });
    useEnvironmentsStore.setState({ environments: [env], groups: [] });
    useImportExportState.setState({ curlDialogOpen: false });
    useToastStore.setState({ toasts: [] });
  });

  afterEach(() => {
    cleanup();
  });

  describe("pasting into the URL field", () => {
    it("imports a cURL command instead of typing it, with the warnings", async () => {
      store.applyCurl.mockResolvedValue({ warnings: ["Ignored option -L."] });
      render(<ConnectedUrlBar />);
      const event = paste("  curl -L https://api.test/items");
      expect(event.defaultPrevented).toBe(true);
      expect(store.applyCurl).toHaveBeenCalledWith("t1", "  curl -L https://api.test/items");
      await vi.waitFor(() => {
        expect(lastToast()).toMatchObject({
          kind: "info",
          title: "Imported from cURL",
          detail: "Ignored option -L.",
        });
      });
    });

    it("shows a parse error as a notification", async () => {
      store.applyCurl.mockImplementation(() => {
        useTabsStore.setState({ error: { code: "parse", message: "Unclosed quote." } });
        return Promise.resolve(null);
      });
      render(<ConnectedUrlBar />);
      paste("curl 'https://x");
      await vi.waitFor(() => {
        expect(lastToast()).toMatchObject({ kind: "error", detail: "Unclosed quote." });
      });
      expect(useTabsStore.getState().error).toBeNull();
    });

    it("lets other text paste normally", () => {
      render(<ConnectedUrlBar />);
      const event = paste("https://api.test/items?curl=1");
      expect(event.defaultPrevented).toBe(false);
      expect(store.applyCurl).not.toHaveBeenCalled();
    });
  });

  describe("Copy as cURL", () => {
    it("builds the commands when the menu opens and copies within the click", async () => {
      store.exportTabAsCurl.mockImplementation((_id, resolve) =>
        Promise.resolve(resolve ? "curl resolved" : "curl 'https://api.test/me'"),
      );
      render(<ConnectedUrlBar />);
      await userEvent.click(screen.getByRole("button", { name: "Copy as cURL" }));
      expect(store.exportTabAsCurl).toHaveBeenCalledWith("t1", false);
      expect(store.exportTabAsCurl).toHaveBeenCalledWith("t1", true);
      const item = screen.getByRole("menuitem", { name: "Copy as cURL" });
      // No await between the click and the clipboard write (WebKit needs
      // the write inside the user gesture).
      fireEvent.click(item);
      expect(writeText).toHaveBeenCalledWith("curl 'https://api.test/me'");
      expect(store.exportTabAsCurl).toHaveBeenCalledTimes(2);
    });

    it("shows a failure to copy as a notification", async () => {
      store.exportTabAsCurl.mockResolvedValue("curl x");
      writeText.mockRejectedValue(new Error("NotAllowedError"));
      render(<ConnectedUrlBar />);
      await userEvent.click(screen.getByRole("button", { name: "Copy as cURL" }));
      await userEvent.click(screen.getByRole("menuitem", { name: "Copy as cURL" }));
      await vi.waitFor(() => {
        expect(lastToast()).toMatchObject({ kind: "error", title: "Couldn't copy as cURL" });
      });
    });

    it("asks before copying secret values, naming only the variables", async () => {
      store.exportTabAsCurl.mockImplementation((_id, resolve) =>
        Promise.resolve(resolve ? "curl -H 'Authorization: Bearer s3cr3t' x" : "curl x"),
      );
      render(<ConnectedUrlBar />);
      await userEvent.click(screen.getByRole("button", { name: "Copy as cURL" }));
      await userEvent.click(screen.getByRole("menuitem", { name: "Copy with values" }));
      const dialog = screen.getByRole("alertdialog", { name: "Copy with secret values?" });
      expect(dialog.textContent).toContain("token");
      expect(dialog.textContent).not.toContain("s3cr3t");
      expect(writeText).not.toHaveBeenCalled();
      await userEvent.click(within(dialog).getByRole("button", { name: "Copy" }));
      expect(writeText).toHaveBeenCalledWith("curl -H 'Authorization: Bearer s3cr3t' x");
    });

    it("copies with values at once when no secret is used", async () => {
      useTabsStore.setState({ tabs: [{ ...tab, draft: createEmptyDraft() }] });
      store.exportTabAsCurl.mockImplementation((_id, resolve) =>
        Promise.resolve(resolve ? "curl resolved" : "curl x"),
      );
      render(<ConnectedUrlBar />);
      await userEvent.click(screen.getByRole("button", { name: "Copy as cURL" }));
      await userEvent.click(screen.getByRole("menuitem", { name: "Copy with values" }));
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(writeText).toHaveBeenCalledWith("curl resolved");
    });

    it("disables Copy with values without an active environment", async () => {
      useEnvironmentsStore.setState({ environments: [{ ...env, isActive: false }] });
      render(<ConnectedUrlBar />);
      await userEvent.click(screen.getByRole("button", { name: "Copy as cURL" }));
      expect(
        screen.getByRole("menuitem", { name: "Copy with values" }).getAttribute("aria-disabled"),
      ).toBe("true");
    });
  });

  describe("Import cURL dialog", () => {
    it("opens the command in a new tab with its warnings", async () => {
      store.openFromCurl.mockResolvedValue({ tabId: "t9", warnings: [] });
      useImportExportState.setState({ curlDialogOpen: true });
      render(<CurlImportDialog />);
      const dialog = screen.getByRole("dialog", { name: "Import cURL" });
      const importButton = within(dialog).getByRole("button", { name: "Import" });
      expect(importButton).toHaveProperty("disabled", true);
      await userEvent.type(within(dialog).getByRole("textbox", { name: "cURL command" }), "curl x");
      await userEvent.click(importButton);
      expect(store.openFromCurl).toHaveBeenCalledWith("curl x");
      expect(useImportExportState.getState().curlDialogOpen).toBe(false);
      expect(lastToast()).toMatchObject({
        kind: "info",
        title: "Imported from cURL",
        detail: null,
      });
    });

    it("keeps the error in the dialog", async () => {
      store.openFromCurl.mockImplementation(() => {
        useTabsStore.setState({ error: { code: "parse", message: "Not a cURL command." } });
        return Promise.resolve(null);
      });
      useImportExportState.setState({ curlDialogOpen: true });
      render(<CurlImportDialog />);
      await userEvent.type(screen.getByRole("textbox", { name: "cURL command" }), "wget x");
      await userEvent.click(screen.getByRole("button", { name: "Import" }));
      expect(screen.getByRole("alert").textContent).toBe("Not a cURL command.");
      expect(useImportExportState.getState().curlDialogOpen).toBe(true);
    });
  });
});
