/**
 * The first of `base`, `base 2`, `base 3`, … not in `taken`. Names are
 * compared as SQLite does for the unique name column: exactly.
 */
export function firstFreeName(base: string, taken: readonly string[]): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base} ${String(n)}`)) n += 1;
  return `${base} ${String(n)}`;
}
