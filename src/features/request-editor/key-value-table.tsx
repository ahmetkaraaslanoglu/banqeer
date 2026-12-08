import { Check, Lock, X } from "lucide-react";
import type { ReactNode } from "react";

import { Hint } from "@/components/ui/hint";
import { VariableInput } from "@/components/editor/variable-input";
import type { KeyValue } from "@/lib/ipc/schemas/request";
import { cn } from "@/lib/utils";

type KeyValueTableProps = {
  rows: KeyValue[];
  onChange: (rows: KeyValue[]) => void;
  /** Singular noun for accessible names, e.g. "Param" → "Param 1 key". */
  label: string;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  /** Extra note under a row's value, by row index. */
  notes?: Partial<Record<number, string>>;
  /** Read-only rows shown first (e.g. headers Banqeer adds). */
  fixedRows?: readonly { key: string; value: string }[];
  fixedRowsLabel?: string;
};

/** Editable key/value rows with a trailing empty row for adding. */
export function KeyValueTable({
  rows,
  onChange,
  label,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  notes,
  fixedRows = [],
  fixedRowsLabel = "Read-only",
}: KeyValueTableProps) {
  const replace = (index: number, row: KeyValue) => {
    onChange(rows.map((entry, i) => (i === index ? row : entry)));
  };
  const remove = (index: number) => {
    onChange(rows.filter((_, i) => i !== index));
  };
  const add = (row: KeyValue) => {
    onChange([...rows, row]);
  };

  // Rows are keyed by index, so the trailing row becomes the new row in
  // place and the field being typed in keeps focus.
  return (
    <div role="group" aria-label={`${label}s`} className="text-xs">
      <TableHeader />
      {fixedRows.map((row) => (
        <TableRow
          key={`fixed-${row.key}`}
          enabled
          placeholderRow={false}
          toggle={
            <Hint content={fixedRowsLabel} side="right">
              <span className="text-muted-foreground/70">
                <Lock aria-label={fixedRowsLabel} className="size-3" />
              </span>
            </Hint>
          }
          remove={null}
        >
          <span className="flex h-7 items-center truncate px-2 font-mono text-muted-foreground">
            {row.key}
          </span>
          <span className="flex h-7 items-center truncate px-2 font-mono text-muted-foreground">
            {row.value}
          </span>
        </TableRow>
      ))}
      {[...rows, undefined].map((row, index) => {
        const name = row ? `${label} ${String(index + 1)}` : `New ${label.toLowerCase()}`;
        return (
          <TableRow
            key={index}
            enabled={row?.enabled ?? true}
            placeholderRow={!row}
            toggle={
              row && (
                <RowCheckbox
                  label={`Enable ${name}`}
                  checked={row.enabled}
                  onChange={(enabled) => {
                    replace(index, { ...row, enabled });
                  }}
                />
              )
            }
            remove={
              row && (
                <RemoveButton
                  label={`Remove ${name}`}
                  onClick={() => {
                    remove(index);
                  }}
                />
              )
            }
          >
            <CellInput
              aria-label={`${name} key`}
              placeholder={keyPlaceholder}
              value={row?.key ?? ""}
              onChange={(key) => {
                if (row) replace(index, { ...row, key });
                else add({ key, value: "", enabled: true });
              }}
            />
            <div className="flex min-w-0 flex-col">
              <CellInput
                aria-label={`${name} value`}
                placeholder={valuePlaceholder}
                value={row?.value ?? ""}
                onChange={(value) => {
                  if (row) replace(index, { ...row, value });
                  else add({ key: "", value, enabled: true });
                }}
              />
              {notes?.[index] && (
                <span className="px-2 pb-1 font-sans text-[11px] text-amber-600 dark:text-amber-400">
                  {notes[index]}
                </span>
              )}
            </div>
          </TableRow>
        );
      })}
    </div>
  );
}

export function TableHeader({ middle }: { middle?: ReactNode }) {
  return (
    <div className="flex h-6 items-center border-b text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
      <span className="w-8 shrink-0" />
      <span className="grid flex-1 grid-cols-2 gap-px">
        <span className="px-2">Key</span>
        <span className="flex items-center gap-2 px-2">
          {middle}
          Value
        </span>
      </span>
      <span className="w-8 shrink-0" />
    </div>
  );
}

type TableRowProps = {
  enabled: boolean;
  placeholderRow: boolean;
  toggle: ReactNode;
  remove: ReactNode;
  children: ReactNode;
};

export function TableRow({ enabled, placeholderRow, toggle, remove, children }: TableRowProps) {
  return (
    <div
      className={cn(
        "group flex min-h-7 items-stretch border-b border-border/70 hover:bg-muted/40",
        !enabled && "text-muted-foreground/70",
        placeholderRow && "opacity-70 focus-within:opacity-100",
      )}
    >
      <span className="flex w-8 shrink-0 items-center justify-center">{toggle}</span>
      <div className="grid flex-1 grid-cols-2 divide-x divide-border/70 border-x border-border/70">
        {children}
      </div>
      <span className="flex w-8 shrink-0 items-center justify-center">{remove}</span>
    </div>
  );
}

type CellInputProps = {
  value: string;
  onChange: (value: string) => void;
  "aria-label": string;
  placeholder?: string;
  type?: "text" | "password";
};

export function CellInput({
  value,
  onChange,
  placeholder,
  type = "text",
  ...rest
}: CellInputProps) {
  return (
    <VariableInput
      type={type}
      containerClassName="w-full"
      aria-label={rest["aria-label"]}
      placeholder={placeholder}
      value={value}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      onChange={(event) => {
        onChange(event.target.value);
      }}
      className="h-7 w-full min-w-0 bg-transparent px-2 font-mono text-xs outline-none placeholder:font-sans placeholder:text-muted-foreground/60 focus:bg-background"
    />
  );
}

export function RowCheckbox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-label={label}
      aria-checked={checked}
      onClick={() => {
        onChange(!checked);
      }}
      className={cn(
        "flex size-3.5 items-center justify-center rounded-[4px] border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        checked
          ? "border-foreground/80 bg-foreground/80 text-background"
          : "border-muted-foreground/50 bg-transparent hover:border-foreground/60",
      )}
    >
      {checked && <Check aria-hidden strokeWidth={3.5} className="size-2.5" />}
    </button>
  );
}

export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-5 items-center justify-center rounded-sm text-muted-foreground opacity-0 outline-none group-hover:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <X aria-hidden className="size-3.5" />
    </button>
  );
}
