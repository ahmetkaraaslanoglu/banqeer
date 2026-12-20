// `pnpm db:fresh`: deletes the local development database so the app
// recreates it from `src-tauri/migrations/0001_initial_schema.sql` on its
// next start. Close the app first. Development only: it deletes the
// database of development builds (`<identifier>.dev`, task 0036), never the
// one an installed banqeer uses.
//
// The location matches Tauri's app data directory for the identifier in
// `src-tauri/tauri.conf.json` (ADR-0009). Deletes only the database files.

import { existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Development builds use `<identifier>.dev` (src-tauri/src/app_dirs.rs).
const IDENTIFIER = "dev.banqeer.desktop.dev";
const DB_FILE = "banqeer.db";

function appDataDir() {
  switch (process.platform) {
    case "darwin":
      return join(homedir(), "Library", "Application Support", IDENTIFIER);
    case "win32":
      return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), IDENTIFIER);
    default:
      return join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), IDENTIFIER);
  }
}

const dir = appDataDir();
const files = [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`].map((name) => join(dir, name));
const present = files.filter((file) => existsSync(file));

if (present.length === 0) {
  console.log(`No database in ${dir}; nothing to delete.`);
} else {
  for (const file of present) rmSync(file);
  console.log(`Deleted the database in ${dir}.`);
  console.log("Start the app (pnpm tauri dev) to create a fresh one.");
}
