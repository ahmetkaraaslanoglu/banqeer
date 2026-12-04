import { open } from "@tauri-apps/plugin-dialog";

/** Opens the native file picker for one file; `null` when cancelled. */
export async function pickFile(): Promise<string | null> {
  const selected = await open({ multiple: false, directory: false });
  return typeof selected === "string" ? selected : null;
}

/** The last path segment, for showing a chosen file. */
export function fileName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}
