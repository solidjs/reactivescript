// What the pages need from the app shell, and what a page looks like to it.

export interface Page {
  readonly root: HTMLElement;
  /** Called when the page is left. Pending work must not touch the DOM afterwards. */
  dispose(): void;
}

export interface HelpSeed {
  readonly query: string;
  readonly hitId: number;
}

export interface Shell {
  /** Sets the open-issue count shown on the issues tab; null shows no count. */
  setOpenCount(count: number | null): void;
  /** Leaves for the help page, starting it with the given query and selected hit. */
  openHelp(seed: HelpSeed): void;
}
