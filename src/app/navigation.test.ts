import { beforeEach, describe, expect, it } from "vitest";

import { settingsPageLabel, useNavigationStore } from "./navigation";

function state() {
  return useNavigationStore.getState();
}

describe("navigation store", () => {
  beforeEach(() => {
    useNavigationStore.setState({
      section: "collections",
      sidebarOpen: false,
      mainView: "tabs",
      settingsPage: "general",
    });
  });

  it("selecting Settings always starts at General; other sections show the requests", () => {
    state().openSettings("about");
    expect(state()).toMatchObject({ mainView: "settings", settingsPage: "about" });
    state().select("history");
    expect(state()).toMatchObject({ section: "history", mainView: "tabs", sidebarOpen: true });
    state().select("settings");
    expect(state()).toMatchObject({
      section: "settings",
      mainView: "settings",
      settingsPage: "general",
    });
    state().select("environments");
    expect(state().mainView).toBe("tabs");
  });

  it("openSettings opens a page, General by default", () => {
    state().openSettings("shortcuts");
    expect(state()).toMatchObject({
      section: "settings",
      sidebarOpen: true,
      mainView: "settings",
      settingsPage: "shortcuts",
    });
    state().openSettings();
    expect(state().settingsPage).toBe("general");
  });

  it("labels settings pages", () => {
    expect(settingsPageLabel("general")).toBe("General");
    expect(settingsPageLabel("about")).toBe("About");
  });
});
