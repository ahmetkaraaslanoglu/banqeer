import type { Ref } from "react";

import {
  CodeEditor,
  type CodeEditorHandle,
  type CodeLanguage,
} from "@/components/editor/code-editor";
import { useEditorSettings } from "@/features/settings/ui-store";
import type { ResponseBody as Body } from "@/lib/ipc/schemas/http";
import { formatBytes } from "@/lib/utils/format";

type ResponseBodyProps = {
  body: Body;
  sizeBytes: number;
  /** The text to show (pretty or raw); ignored for binary bodies. */
  text: string;
  language: CodeLanguage;
  /** Collapse / expand all, for the toolbar. */
  editorRef?: Ref<CodeEditorHandle>;
};

/** The body preview: read-only editor, or a note for binary and empty bodies. */
export function ResponseBody({ body, sizeBytes, text, language, editorRef }: ResponseBodyProps) {
  const editorSettings = useEditorSettings();
  if (body.kind === "binary") {
    return (
      <p className="p-3 text-xs text-muted-foreground">
        Binary body ({formatBytes(sizeBytes)}), not shown. Use Save to file to keep it.
      </p>
    );
  }
  if (body.text === "") {
    return <p className="p-3 text-xs text-muted-foreground">This response has no body.</p>;
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {body.truncated && (
        <p className="border-b px-3 py-1 text-[11px] text-amber-600 dark:text-amber-400">
          Preview truncated at 2 MB. Save to file to get the full body.
        </p>
      )}
      <CodeEditor
        value={text}
        language={language}
        ariaLabel="Response body"
        readOnly
        folding
        settings={editorSettings}
        ref={editorRef}
        className="min-h-0 flex-1"
      />
    </div>
  );
}
