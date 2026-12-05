import type { AppError } from "@/lib/ipc/errors";
import type { EnvironmentVariable } from "@/lib/ipc/schemas/environment";

/** Field errors of the environment editor; `keys` is by displayed row index. */
export type EditorErrors = {
  name?: string;
  keys: Partial<Record<number, string>>;
  general?: string;
};

/** The grammar of a variable name (ADR-0007, `src-tauri/src/variables.rs`). */
const KEY_PATTERN = /^[A-Za-z0-9_.-]+$/;

export function hasErrors(errors: EditorErrors): boolean {
  return (
    errors.name !== undefined || errors.general !== undefined || Object.keys(errors.keys).length > 0
  );
}

/**
 * Client checks before saving. `rows[i]` is shown at `displayed[i]`; key
 * errors are reported there.
 */
export function validateEnvironment(
  name: string,
  rows: readonly Pick<EnvironmentVariable, "key">[],
  displayed: readonly number[],
): EditorErrors {
  const errors: EditorErrors = { keys: {} };
  if (name.trim() === "") errors.name = "Enter a name.";
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const at = displayed[i] ?? i;
    if (row.key === "") errors.keys[at] = "Enter a key.";
    else if (!KEY_PATTERN.test(row.key)) errors.keys[at] = "Use letters, digits, _, ., or -.";
    else if (seen.has(row.key)) errors.keys[at] = "This key is already used.";
    seen.add(row.key);
  });
  return errors;
}

/** Maps a failed `environment_save` to the editor's fields. */
export function editorErrors(error: AppError, displayed: readonly number[]): EditorErrors {
  const field = error.details?.["field"];
  if (error.code === "conflict" || field === "name") {
    return { name: error.message, keys: {} };
  }
  if (typeof field === "string") {
    const match = /^variables\.(\d+)\.key$/.exec(field);
    const index = match ? displayed[Number(match[1])] : undefined;
    if (index !== undefined) return { keys: { [index]: error.message } };
  }
  return { keys: {}, general: error.message };
}
