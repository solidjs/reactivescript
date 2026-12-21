export type PageName = "issues" | "help" | "settings";

export interface HelpInit {
  query: string;
  hit?: { id: number; name: string };
}

/** What a page may ask of the app shell. */
export interface Shell {
  go(page: PageName, init?: HelpInit): void;
  setOpenCount(n: number): void;
  adjustOpenCount(delta: number): void;
}
