export interface Page {
  /** Called when the page is left: late answers must not touch the screen any more. */
  dispose(): void;
}

/** What a page may ask of the app around it. */
export interface Shell {
  /** Set the open-issue count (the issues page, after its open list answered). */
  setOpenCount(n: number): void;
  /** Move the open-issue count by `delta`, if it is known. */
  adjustOpenCount(delta: number): void;
  /** Open the help page with `query` typed in and the hit `hitId` selected once its results arrive. */
  openHelp(query: string, hitId: number): void;
}
