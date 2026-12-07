import { useId } from "react";

import { SelectMenu } from "@/components/ui/select-menu";
import { Switch } from "@/components/ui/switch";
import type { EditorSettings } from "@/lib/ipc/schemas/settings";

import { SettingRow, SettingsCard, SettingsPage } from "../settings-layout";
import { useUiSettingsStore } from "../ui-store";

const FONT_SIZE_OPTIONS = [
  { value: "11", label: "11 px" },
  { value: "12", label: "12 px" },
  { value: "13", label: "13 px" },
  { value: "14", label: "14 px" },
  { value: "16", label: "16 px" },
] as const;

const TAB_SIZE_OPTIONS = [
  { value: "2", label: "2 spaces" },
  { value: "4", label: "4 spaces" },
] as const;

export function EditorPage() {
  const editor = useUiSettingsStore((state) => state.uiSettings.editor);
  const setEditor = useUiSettingsStore((state) => state.setEditor);
  const error = useUiSettingsStore((state) => state.error);

  return (
    <SettingsPage title="Editor" description="How request and response editors look and behave.">
      <SettingsCard title="Text">
        <SettingRow
          label="Font size"
          description="In request bodies and responses."
          control={
            <SelectMenu
              label="Font size"
              value={String(editor.fontSize) as (typeof FONT_SIZE_OPTIONS)[number]["value"]}
              options={FONT_SIZE_OPTIONS}
              onChange={(value) =>
                void setEditor({ fontSize: Number(value) as EditorSettings["fontSize"] })
              }
              className="min-w-28"
            />
          }
        />
        <SettingRow
          label="Tab width"
          description="Indentation in request bodies."
          control={
            <SelectMenu
              label="Tab width"
              value={String(editor.tabSize) as (typeof TAB_SIZE_OPTIONS)[number]["value"]}
              options={TAB_SIZE_OPTIONS}
              onChange={(value) =>
                void setEditor({ tabSize: Number(value) as EditorSettings["tabSize"] })
              }
              className="min-w-28"
            />
          }
        />
        <SwitchRow
          label="Wrap long lines"
          description="Break long lines instead of scrolling sideways."
          checked={editor.wordWrap}
          onChange={(wordWrap) => void setEditor({ wordWrap })}
        />
      </SettingsCard>
      <SettingsCard title="Behavior">
        <SwitchRow
          label="Pretty-print JSON responses"
          description="Open JSON responses indented. Off opens them raw; you can switch per response."
          checked={editor.autoPretty}
          onChange={(autoPretty) => void setEditor({ autoPretty })}
        />
        <SwitchRow
          label="Auto-close brackets and quotes"
          description="In JSON request bodies, typing { [ or a quote adds the closing one."
          checked={editor.autoCloseBrackets}
          onChange={(autoCloseBrackets) => void setEditor({ autoCloseBrackets })}
        />
      </SettingsCard>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error.message}
        </p>
      )}
    </SettingsPage>
  );
}

type SwitchRowProps = {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
};

function SwitchRow({ label, description, checked, onChange }: SwitchRowProps) {
  const id = useId();
  return (
    <SettingRow
      label={label}
      description={description}
      htmlFor={id}
      control={<Switch id={id} checked={checked} onCheckedChange={onChange} />}
    />
  );
}
