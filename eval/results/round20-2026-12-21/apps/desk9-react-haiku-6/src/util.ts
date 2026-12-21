/** The text to show for a failure. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A copy of `items` with `item` inserted at `index` (clamped to the list). */
export function insertAt<T>(items: readonly T[], index: number, item: T): T[] {
  const next = [...items];
  next.splice(Math.min(Math.max(index, 0), next.length), 0, item);
  return next;
}

/** What the help page starts with when opened from a related-help hit. */
export type OpenHelp = { query: string; hitId: number };
