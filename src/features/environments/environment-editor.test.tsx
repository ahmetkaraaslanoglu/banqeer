import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppError } from "@/lib/ipc/errors";
import type {
  Environment,
  EnvironmentGroup,
  StoredEnvironment,
  StoredEnvironmentGroup,
} from "@/lib/ipc/schemas/environment";

import { EnvironmentEditor } from "./environment-editor";
import { useEnvironmentsStore } from "./store";

vi.mock("@/lib/ipc/commands/environments", () => ({}));

const local: StoredEnvironment = {
  id: "e1",
  groupId: null,
  name: "Local",
  isActive: true,
  variables: [
    { id: "v1", key: "baseUrl", value: "https://httpbin.org", isSecret: false, enabled: true },
    { id: "v2", key: "token", value: "s3cr3t", isSecret: true, enabled: true },
  ],
};

let save: ReturnType<typeof vi.fn<(environment: Environment) => Promise<StoredEnvironment | null>>>;
let onClose: ReturnType<typeof vi.fn<() => void>>;

function failWith(error: AppError) {
  save.mockImplementation(() => {
    useEnvironmentsStore.setState({ error });
    return Promise.resolve(null);
  });
}

function field(label: string) {
  return screen.getByRole("textbox", { name: label }) as HTMLInputElement;
}

function renderEditor() {
  render(
    <EnvironmentEditor target={{ kind: "environment", environment: local }} onClose={onClose} />,
  );
}

describe("EnvironmentEditor", () => {
  beforeEach(() => {
    save = vi.fn((environment: Environment) =>
      Promise.resolve({ ...environment, id: environment.id ?? "x" }),
    );
    onClose = vi.fn();
    useEnvironmentsStore.setState({
      environments: [local],
      groups: [],
      error: null,
      saving: false,
      save,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the name and variables, secrets masked", () => {
    renderEditor();
    expect(screen.getByRole("dialog", { name: "Edit environment" })).toBeDefined();
    expect(field("Name").value).toBe("Local");
    expect(field("Variable 1 key").value).toBe("baseUrl");
    expect(field("Variable 1 value").value).toBe("https://httpbin.org");
    const secret = screen.getByLabelText("Variable 2 value") as HTMLInputElement;
    expect(secret.type).toBe("password");
    expect(
      screen.getByRole("button", { name: "Variable 2 secret" }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("reveals and hides a secret value", async () => {
    renderEditor();
    await userEvent.click(screen.getByRole("button", { name: "Show Variable 2 value" }));
    expect((screen.getByLabelText("Variable 2 value") as HTMLInputElement).type).toBe("text");
    await userEvent.click(screen.getByRole("button", { name: "Hide Variable 2 value" }));
    expect((screen.getByLabelText("Variable 2 value") as HTMLInputElement).type).toBe("password");
  });

  it("masks a value when its row becomes secret", async () => {
    renderEditor();
    await userEvent.click(screen.getByRole("button", { name: "Variable 1 secret" }));
    expect((screen.getByLabelText("Variable 1 value") as HTMLInputElement).type).toBe("password");
  });

  it("adds, edits, disables, and removes variables, then saves", async () => {
    renderEditor();
    await userEvent.type(field("New variable key"), "userId");
    await userEvent.type(field("Variable 3 value"), "42");
    await userEvent.clear(field("Variable 1 value"));
    await userEvent.type(field("Variable 1 value"), "http://localhost");
    await userEvent.click(screen.getByRole("checkbox", { name: "Enable Variable 2" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove Variable 2" }));
    await userEvent.clear(field("Name"));
    await userEvent.type(field("Name"), " Dev ");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(save).toHaveBeenCalledWith({
      id: "e1",
      groupId: null,
      name: "Dev",
      isActive: true,
      variables: [
        { id: "v1", key: "baseUrl", value: "http://localhost", isSecret: false, enabled: true },
        { id: null, key: "userId", value: "42", isSecret: false, enabled: true },
      ],
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("drops rows with neither key nor value", async () => {
    renderEditor();
    await userEvent.type(field("New variable key"), "x");
    await userEvent.clear(field("Variable 3 key"));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save.mock.calls[0]?.[0].variables).toHaveLength(2);
  });

  it("checks the name and keys before saving", async () => {
    renderEditor();
    await userEvent.clear(field("Name"));
    await userEvent.clear(field("Variable 1 key"));
    await userEvent.type(field("Variable 1 key"), "token");
    await userEvent.type(field("New variable key"), "bad key");
    await userEvent.type(field("New variable value"), "v");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(save).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Enter a name.")).toBeDefined();
    expect(within(dialog).getByText("This key is already used.")).toBeDefined();
    expect(within(dialog).getByText("Use letters, digits, _, ., or -.")).toBeDefined();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("maps server errors to their fields, else shows them at the bottom", async () => {
    renderEditor();
    failWith({ code: "conflict", message: "An environment with this name already exists." });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("An environment with this name already exists.")).toBeDefined();
    expect(useEnvironmentsStore.getState().error).toBeNull();

    failWith({
      code: "validation",
      message: "Variable names must be unique in an environment.",
      details: { field: "variables.1.key" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Variable names must be unique in an environment.")).toBeDefined();

    failWith({ code: "database", message: "Disk full." });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toBe("Disk full.");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes at once on Cancel without changes", async () => {
    renderEditor();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("asks before discarding changes", async () => {
    renderEditor();
    await userEvent.type(field("Name"), "!");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("alertdialog", { name: "Discard changes?" })).toBeDefined();
    await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(field("Name").value).toBe("Local!");

    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(onClose).toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("shows the group's variables read-only, masked, and marks overridden ones", () => {
    const buca: StoredEnvironmentGroup = {
      id: "g1",
      name: "Buca",
      variables: [
        { id: "gv1", key: "host", value: "buca.test", isSecret: false, enabled: true },
        { id: "gv2", key: "token", value: "group-secret", isSecret: true, enabled: true },
        { id: "gv3", key: "off", value: "x", isSecret: false, enabled: false },
      ],
    };
    useEnvironmentsStore.setState({ groups: [buca] });
    render(
      <EnvironmentEditor
        target={{ kind: "environment", environment: { ...local, groupId: "g1" } }}
        onClose={onClose}
      />,
    );
    const inherited = screen.getByRole("group", { name: "Inherited from Buca" });
    expect(inherited.textContent).toContain("hostbuca.testFrom Buca");
    expect(inherited.textContent).toContain("token••••••Overridden");
    expect(inherited.textContent).not.toContain("group-secret");
    expect(inherited.textContent).not.toContain("off");
  });

  it("edits and saves a group", async () => {
    const saveGroup = vi.fn((group: EnvironmentGroup) =>
      Promise.resolve({ ...group, id: group.id ?? "g1" }),
    );
    useEnvironmentsStore.setState({ saveGroup });
    const group: StoredEnvironmentGroup = { id: "g1", name: "Buca", variables: [] };
    render(<EnvironmentEditor target={{ kind: "group", group }} onClose={onClose} />);
    expect(screen.getByRole("dialog", { name: "Edit group" })).toBeDefined();
    await userEvent.type(field("New variable key"), "baseUrl");
    await userEvent.type(field("Variable 1 value"), "https://buca.test");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saveGroup).toHaveBeenCalledWith({
      id: "g1",
      name: "Buca",
      variables: [
        { id: null, key: "baseUrl", value: "https://buca.test", isSecret: false, enabled: true },
      ],
    });
    expect(save).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});
