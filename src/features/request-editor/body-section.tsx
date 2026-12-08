import { ChevronDown, FileUp, X } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { Hint } from "@/components/ui/hint";
import { CodeEditor } from "@/components/editor/code-editor";
import { languageForContentType } from "@/components/editor/languages";
import { useVariables } from "@/components/editor/variables";
import { useEditorSettings } from "@/features/settings/ui-store";
import type { RequestBody } from "@/lib/ipc/schemas/request";

import { BODY_TYPES, RAW_CONTENT_TYPES, switchBody } from "./body-types";
import { KeyValueTable } from "./key-value-table";
import { MultipartTable } from "./multipart-table";
import { OptionMenu } from "./option-menu";
import { fileName, pickFile } from "./pick-file";

type BodySectionProps = {
  body: RequestBody;
  onChange: (body: RequestBody) => void;
};

/** Body type menu and the editor for the chosen type. */
export function BodySection({ body, onChange }: BodySectionProps) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex items-center gap-2">
        <OptionMenu
          label="Body type"
          value={body.type}
          options={BODY_TYPES}
          onChange={(type) => {
            onChange(switchBody(body, type));
          }}
        />
        {body.type === "raw" && (
          <ContentTypeField
            value={body.contentType}
            onChange={(contentType) => {
              onChange({ ...body, contentType });
            }}
          />
        )}
      </div>
      <BodyEditor body={body} onChange={onChange} />
    </div>
  );
}

function BodyEditor({ body, onChange }: BodySectionProps) {
  const variables = useVariables();
  const editorSettings = useEditorSettings();
  switch (body.type) {
    case "none":
      return <p className="py-2 text-xs text-muted-foreground">This request has no body.</p>;
    case "json":
    case "raw":
      return (
        <CodeEditor
          ariaLabel="Body"
          variables={variables}
          folding
          settings={editorSettings}
          value={body.text}
          language={body.type === "json" ? "json" : languageForContentType(body.contentType)}
          onChange={(text) => {
            onChange({ ...body, text });
          }}
          className="min-h-32 flex-1 rounded-md border"
        />
      );
    case "formUrlEncoded":
      return (
        <KeyValueTable
          rows={body.fields}
          label="Field"
          onChange={(fields) => {
            onChange({ ...body, fields });
          }}
        />
      );
    case "multipart":
      return (
        <MultipartTable
          parts={body.parts}
          onChange={(parts) => {
            onChange({ ...body, parts });
          }}
        />
      );
    case "binary":
      return (
        <BinaryFile
          filePath={body.filePath}
          onChange={(filePath) => {
            onChange({ type: "binary", filePath });
          }}
        />
      );
  }
}

function ContentTypeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex h-7 min-w-0 items-stretch rounded-md border bg-muted/40 has-[input:focus]:border-ring has-[input:focus]:bg-background">
      <input
        aria-label="Content type"
        placeholder="Content type"
        value={value}
        spellCheck={false}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        className="w-48 min-w-0 bg-transparent px-2 font-mono text-xs outline-none placeholder:font-sans"
      />
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger
          aria-label="Content type presets"
          className="flex w-6 items-center justify-center border-l text-muted-foreground outline-none hover:bg-foreground/5 focus-visible:bg-foreground/10 data-[state=open]:bg-foreground/5"
        >
          <ChevronDown aria-hidden className="size-3" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            className="z-50 min-w-48 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
          >
            {RAW_CONTENT_TYPES.map((type) => (
              <DropdownMenu.Item
                key={type}
                onSelect={() => {
                  onChange(type);
                }}
                className="flex h-7 cursor-default items-center rounded-sm px-2 font-mono text-xs outline-none select-none data-[highlighted]:bg-accent"
              >
                {type}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}

function BinaryFile({
  filePath,
  onChange,
}: {
  filePath: string | null;
  onChange: (filePath: string | null) => void;
}) {
  const choose = async () => {
    const path = await pickFile();
    if (path !== null) onChange(path);
  };
  return (
    <div className="flex items-center gap-3 rounded-md border border-dashed p-3 text-xs">
      <button
        type="button"
        onClick={() => void choose()}
        className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border bg-muted/40 px-2.5 font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <FileUp aria-hidden className="size-3.5" />
        Choose file
      </button>
      {filePath === null ? (
        <span className="text-muted-foreground">No file chosen. The file is sent as is.</span>
      ) : (
        <>
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-mono font-medium">{fileName(filePath)}</span>
            <Hint content={filePath} whenTruncated>
              <span className="truncate text-muted-foreground">{filePath}</span>
            </Hint>
          </span>
          <button
            type="button"
            aria-label="Clear file"
            onClick={() => {
              onChange(null);
            }}
            className="ml-auto flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <X aria-hidden className="size-3.5" />
          </button>
        </>
      )}
    </div>
  );
}
