import { Eye, EyeOff, Lock, LockOpen } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CellInput,
  RemoveButton,
  RowCheckbox,
  TableHeader,
  TableRow,
} from "@/features/request-editor/key-value-table";
import type { EnvironmentVariable, StoredEnvironment } from "@/lib/ipc/schemas/environment";
import { cn } from "@/lib/utils";

import { editorErrors, hasErrors, validateEnvironment, type EditorErrors } from "./editor-errors";
import { useEnvironmentsStore } from "./store";

type Row = EnvironmentVariable & { revealed: boolean };

const NO_ERRORS: EditorErrors = { keys: {} };

function toRows(environment: StoredEnvironment): Row[] {
  return environment.variables.map((variable) => ({ ...variable, revealed: false }));
}

function sameContent(name: string, rows: Row[], environment: StoredEnvironment): boolean {
  const strip = (list: EnvironmentVariable[]) =>
    list.map(({ id, key, value, isSecret, enabled }) => ({ id, key, value, isSecret, enabled }));
  return (
    name === environment.name &&
    JSON.stringify(strip(rows)) === JSON.stringify(strip(environment.variables))
  );
}

type EnvironmentEditorProps = {
  /** The environment to edit; `null` closes the dialog. */
  environment: StoredEnvironment | null;
  onClose: () => void;
};

/** "Edit environment": the name and the variables table. */
export function EnvironmentEditor({ environment, onClose }: EnvironmentEditorProps) {
  return (
    <Dialog
      open={environment !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {/* Keyed so each environment starts from its stored state. */}
      {environment && (
        <EditorBody key={environment.id} environment={environment} onClose={onClose} />
      )}
    </Dialog>
  );
}

function EditorBody({
  environment,
  onClose,
}: {
  environment: StoredEnvironment;
  onClose: () => void;
}) {
  const save = useEnvironmentsStore((state) => state.save);
  const saving = useEnvironmentsStore((state) => state.saving);
  const clearError = useEnvironmentsStore((state) => state.clearError);
  const [name, setName] = useState(environment.name);
  const [rows, setRows] = useState<Row[]>(() => toRows(environment));
  const [errors, setErrors] = useState<EditorErrors>(NO_ERRORS);
  const [confirming, setConfirming] = useState(false);
  const nameId = useId();
  const dirty = !sameContent(name, rows, environment);

  const close = () => {
    if (dirty) setConfirming(true);
    else onClose();
  };

  const replace = (index: number, row: Row) => {
    setRows(rows.map((entry, i) => (i === index ? row : entry)));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // Rows with neither key nor value are dropped; `kept` maps back to rows.
    const kept = rows.flatMap((row, index) => (row.key === "" && row.value === "" ? [] : [index]));
    const variables = kept.map((index) => {
      const { id, key, value, isSecret, enabled } = rows[index] as Row;
      return { id, key, value, isSecret, enabled };
    });
    const local = validateEnvironment(name, variables, kept);
    setErrors(local);
    if (hasErrors(local)) return;

    const stored = await save({
      id: environment.id,
      name: name.trim(),
      isActive: environment.isActive,
      variables,
    });
    if (stored) {
      onClose();
      return;
    }
    const failure = useEnvironmentsStore.getState().error;
    if (failure) {
      setErrors(editorErrors(failure, kept));
      clearError();
    }
  };

  return (
    <>
      <DialogContent
        className="gap-3 sm:max-w-2xl"
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          close();
        }}
        onPointerDownOutside={(event) => {
          event.preventDefault();
          close();
        }}
      >
        <DialogTitle>Edit environment</DialogTitle>
        <DialogDescription className="text-xs">
          Use variables as {"{{name}}"} in URLs, headers, auth, and bodies. Secret values are masked
          but stored as plain text on this device.
        </DialogDescription>
        <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={nameId} className="text-xs font-medium text-muted-foreground">
              Name
            </label>
            <input
              id={nameId}
              value={name}
              spellCheck={false}
              aria-invalid={errors.name !== undefined}
              onChange={(event) => {
                setName(event.target.value);
              }}
              className="h-8 rounded-md border bg-muted/40 px-2.5 text-sm outline-none focus:border-ring focus:bg-background aria-invalid:border-destructive"
            />
            {errors.name && <p className="text-xs text-destructive">{errors.name}</p>}
          </div>

          {/* The scrollbar sits in the dialog's padding, beside the table, so it
              never covers the remove buttons. */}
          <div className="-mr-3.5 max-h-[50vh] min-h-0 overflow-auto pr-3.5">
            <div className="rounded-md border">
              <VariablesTable
                rows={rows}
                errors={errors.keys}
                onReplace={replace}
                onRows={(next) => {
                  // Removing a row shifts indexes, so old key errors no longer fit.
                  if (next.length < rows.length) setErrors(NO_ERRORS);
                  setRows(next);
                }}
              />
            </div>
          </div>

          {errors.general && (
            <p role="alert" className="text-xs text-destructive">
              {errors.general}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard changes?</AlertDialogTitle>
            <AlertDialogDescription>
              Your changes to {environment.name} have not been saved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "destructive" })}
              onClick={onClose}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

type VariablesTableProps = {
  rows: Row[];
  errors: Partial<Record<number, string>>;
  onReplace: (index: number, row: Row) => void;
  onRows: (rows: Row[]) => void;
};

function VariablesTable({ rows, errors, onReplace, onRows }: VariablesTableProps) {
  const add = (row: Partial<Row>) => {
    onRows([
      ...rows,
      { id: null, key: "", value: "", isSecret: false, enabled: true, revealed: false, ...row },
    ]);
  };

  return (
    <div role="group" aria-label="Variables" className="text-xs">
      <TableHeader />
      {[...rows, undefined].map((row, index) => {
        const name = row ? `Variable ${String(index + 1)}` : "New variable";
        const error = errors[index];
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
                    onReplace(index, { ...row, enabled });
                  }}
                />
              )
            }
            remove={
              row && (
                <RemoveButton
                  label={`Remove ${name}`}
                  onClick={() => {
                    onRows(rows.filter((_, i) => i !== index));
                  }}
                />
              )
            }
          >
            <div className="flex min-w-0 flex-col">
              <CellInput
                aria-label={`${name} key`}
                placeholder="Key"
                value={row?.key ?? ""}
                onChange={(key) => {
                  if (row) onReplace(index, { ...row, key });
                  else add({ key });
                }}
              />
              {error && (
                <span className="px-2 pb-1 font-sans text-[11px] text-destructive">{error}</span>
              )}
            </div>
            <div className="flex min-w-0 items-center pr-1">
              <CellInput
                aria-label={`${name} value`}
                placeholder="Value"
                type={row?.isSecret && !row.revealed ? "password" : "text"}
                value={row?.value ?? ""}
                onChange={(value) => {
                  if (row) onReplace(index, { ...row, value });
                  else add({ value });
                }}
              />
              {row?.isSecret && (
                <IconToggle
                  label={row.revealed ? `Hide ${name} value` : `Show ${name} value`}
                  onClick={() => {
                    onReplace(index, { ...row, revealed: !row.revealed });
                  }}
                >
                  {row.revealed ? (
                    <EyeOff aria-hidden className="size-3.5" />
                  ) : (
                    <Eye aria-hidden className="size-3.5" />
                  )}
                </IconToggle>
              )}
              {row && (
                <IconToggle
                  label={`${name} secret`}
                  pressed={row.isSecret}
                  onClick={() => {
                    onReplace(index, { ...row, isSecret: !row.isSecret, revealed: false });
                  }}
                >
                  {row.isSecret ? (
                    <Lock aria-hidden className="size-3.5" />
                  ) : (
                    <LockOpen aria-hidden className="size-3.5" />
                  )}
                </IconToggle>
              )}
            </div>
          </TableRow>
        );
      })}
    </div>
  );
}

type IconToggleProps = {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
};

function IconToggle({ label, pressed, onClick, children }: IconToggleProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onClick}
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-sm outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring/50",
        pressed ? "text-foreground" : "text-muted-foreground",
      )}
    >
      {children}
    </button>
  );
}
