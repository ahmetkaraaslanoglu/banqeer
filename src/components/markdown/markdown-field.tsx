import { useState } from "react";

import { CodeEditor } from "@/components/editor/code-editor";
import { useEditorSettings } from "@/features/settings/ui-store";
import { cn } from "@/lib/utils";

import { MarkdownView } from "./markdown-view";

export type MarkdownMode = "write" | "preview";

type MarkdownFieldProps = {
  value: string;
  onChange: (value: string) => void;
  /** Accessible name of the editor. */
  label: string;
  placeholder?: string;
  /** Controlled mode; uncontrolled (starting in Write) when omitted. */
  mode?: MarkdownMode;
  onModeChange?: (mode: MarkdownMode) => void;
  className?: string;
};

/** A markdown editor with Write / Preview (ADR-0020). */
export function MarkdownField({
  value,
  onChange,
  label,
  placeholder = "Write in Markdown…",
  mode,
  onModeChange,
  className,
}: MarkdownFieldProps) {
  const [ownMode, setOwnMode] = useState<MarkdownMode>("write");
  const current = mode ?? ownMode;
  const editor = useEditorSettings();
  const setMode = (next: MarkdownMode) => {
    setOwnMode(next);
    onModeChange?.(next);
  };

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col gap-2", className)}>
      <div role="radiogroup" aria-label={`${label} mode`} className="flex gap-1">
        {(["write", "preview"] as const).map((entry) => (
          <button
            key={entry}
            type="button"
            role="radio"
            aria-checked={current === entry}
            onClick={() => {
              setMode(entry);
            }}
            className={cn(
              "h-6 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
              current === entry && "bg-muted text-foreground",
            )}
          >
            {entry === "write" ? "Write" : "Preview"}
          </button>
        ))}
      </div>
      {current === "write" ? (
        <div className="min-h-0 flex-1 overflow-hidden rounded-md border">
          <CodeEditor
            value={value}
            onChange={onChange}
            language="markdown"
            ariaLabel={label}
            placeholder={placeholder}
            settings={{ ...editor, wordWrap: true, autoCloseBrackets: false }}
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto rounded-md border px-4 py-3">
          {value.trim() === "" ? (
            <p className="text-sm text-muted-foreground">Nothing written yet.</p>
          ) : (
            <MarkdownView text={value} />
          )}
        </div>
      )}
    </div>
  );
}
