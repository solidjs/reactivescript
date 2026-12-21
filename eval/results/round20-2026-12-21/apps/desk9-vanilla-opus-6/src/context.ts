import type { Hit } from "./api.js";

export type HelpSeed = { query: string; hits: Hit[]; selectedId: number };

/** What pages may ask of the app shell. */
export interface AppContext {
  /** Set the open-issue count from the issues page's list. `fresh` marks a newly loaded answer. */
  setOpenCount(n: number, fresh: boolean): void;
  /** Adjust the count by `delta` (used when a declined close settles off screen). */
  adjustOpenCount(delta: number): void;
  /** Increments whenever the count is reset from a freshly loaded list. */
  countEpoch(): number;
  /** Open the help page as if the user searched `query` and clicked a hit. */
  openHelp(seed: HelpSeed): void;
}

/** A mounted page; `dispose` is called when the page is left. */
export type Page = { dispose(): void };
