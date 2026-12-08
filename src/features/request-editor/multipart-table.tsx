import { FileUp } from "lucide-react";

import { Hint } from "@/components/ui/hint";
import type { MultipartPart } from "@/lib/ipc/schemas/request";

import { CellInput, RemoveButton, RowCheckbox, TableHeader, TableRow } from "./key-value-table";
import { OptionMenu } from "./option-menu";
import { fileName, pickFile } from "./pick-file";

const KINDS = [
  { value: "text", label: "Text" },
  { value: "file", label: "File" },
] as const;

type MultipartTableProps = {
  parts: MultipartPart[];
  onChange: (parts: MultipartPart[]) => void;
};

/** Multipart rows: text or file parts, with a trailing row for adding. */
export function MultipartTable({ parts, onChange }: MultipartTableProps) {
  const replace = (index: number, part: MultipartPart) => {
    onChange(parts.map((entry, i) => (i === index ? part : entry)));
  };

  const chooseFile = async (index: number, part: MultipartPart) => {
    const path = await pickFile();
    if (path === null) return;
    replace(index, { kind: "file", key: part.key, filePath: path, enabled: part.enabled });
  };

  return (
    <div role="group" aria-label="Parts" className="text-xs">
      <TableHeader />
      {[...parts, undefined].map((part, index) => {
        const name = part ? `Part ${String(index + 1)}` : "New part";
        return (
          <TableRow
            key={index}
            enabled={part?.enabled ?? true}
            placeholderRow={!part}
            toggle={
              part && (
                <RowCheckbox
                  label={`Enable ${name}`}
                  checked={part.enabled}
                  onChange={(enabled) => {
                    replace(index, { ...part, enabled });
                  }}
                />
              )
            }
            remove={
              part && (
                <RemoveButton
                  label={`Remove ${name}`}
                  onClick={() => {
                    onChange(parts.filter((_, i) => i !== index));
                  }}
                />
              )
            }
          >
            <CellInput
              aria-label={`${name} key`}
              placeholder="Key"
              value={part?.key ?? ""}
              onChange={(key) => {
                if (part) replace(index, { ...part, key });
                else onChange([...parts, { kind: "text", key, value: "", enabled: true }]);
              }}
            />
            <div className="flex min-w-0 items-center gap-1 pr-1">
              {part && (
                <OptionMenu
                  label={`${name} kind`}
                  value={part.kind}
                  options={KINDS}
                  className="ml-1 h-5 border-none px-1.5 text-[11px]"
                  onChange={(kind) => {
                    if (kind === part.kind) return;
                    replace(
                      index,
                      kind === "text"
                        ? { kind: "text", key: part.key, value: "", enabled: part.enabled }
                        : { kind: "file", key: part.key, filePath: "", enabled: part.enabled },
                    );
                  }}
                />
              )}
              {part?.kind === "file" ? (
                <Hint content={part.filePath}>
                  <button
                    type="button"
                    aria-label={`${name} file`}
                    onClick={() => void chooseFile(index, part)}
                    className="flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded-sm px-1.5 text-left outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <FileUp aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate font-mono">
                      {part.filePath ? fileName(part.filePath) : "Choose file"}
                    </span>
                  </button>
                </Hint>
              ) : (
                <CellInput
                  aria-label={`${name} value`}
                  placeholder="Value"
                  value={part?.value ?? ""}
                  onChange={(value) => {
                    if (part?.kind === "text") replace(index, { ...part, value });
                    else onChange([...parts, { kind: "text", key: "", value, enabled: true }]);
                  }}
                />
              )}
            </div>
          </TableRow>
        );
      })}
    </div>
  );
}
