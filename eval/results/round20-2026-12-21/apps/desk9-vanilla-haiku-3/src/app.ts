// Shared shell contract between main.ts and the pages.

export interface HelpStart {
  query: string;
  hitId: number;
}

export interface App {
  /** Leaves the current page and opens the help page with a query and a selected hit. */
  openHelp(start: HelpStart): void;
  /** Sets the open-issue count shown on the issues tab. */
  setOpenCount(n: number): void;
  /** Moves the open-issue count by delta (used when a change is rolled back off-page). */
  adjustOpenCount(delta: number): void;
}

export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Calls the API now; a synchronous throw becomes a rejection instead of escaping. */
export function attempt<T>(call: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve) => resolve(call()));
}
