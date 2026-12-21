// Types shared by the shell (main.ts) and the pages.

export type PageName = "issues" | "help" | "settings";

/** A mounted page: its element, and a way to discard it when the user leaves. */
export interface Instance {
  readonly el: HTMLElement;
  dispose(): void;
}

/** What the related-help links hand to the help page. */
export interface HelpHandoff {
  query: string;
  hit: { id: number; name: string };
}

export interface Shell {
  readonly count: OpenCount;
  openHelp(handoff: HelpHandoff): void;
}

/**
 * The open-issue count shown on the issues tab. It is null until the open issues have loaded once.
 * `gen` changes each time the open list loads, so a late restore after a reload can be skipped.
 */
export class OpenCount {
  private v: number | null = null;
  private g = 0;
  private subs: Array<(v: number | null) => void> = [];

  get value(): number | null {
    return this.v;
  }

  get gen(): number {
    return this.g;
  }

  subscribe(fn: (v: number | null) => void): void {
    this.subs.push(fn);
  }

  /** The open list answered with n issues. */
  set(n: number): void {
    this.v = n;
    this.g++;
    this.emit();
  }

  adjust(delta: number): void {
    if (this.v !== null) {
      this.v += delta;
      this.emit();
    }
  }

  private emit(): void {
    for (const fn of this.subs) fn(this.v);
  }
}
