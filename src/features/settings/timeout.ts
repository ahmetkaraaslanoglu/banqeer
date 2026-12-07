/** Upper bound of the timeout field, in seconds (one day). */
export const MAX_TIMEOUT_SECONDS = 86_400;

/** Whole seconds in 0..MAX_TIMEOUT_SECONDS, or `null` for anything else. */
export function parseTimeoutSeconds(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const seconds = Number(trimmed);
  return seconds <= MAX_TIMEOUT_SECONDS ? seconds : null;
}
