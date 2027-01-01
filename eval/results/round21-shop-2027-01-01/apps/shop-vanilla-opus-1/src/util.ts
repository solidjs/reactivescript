/** `450` -> `$4.50` */
export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

let clock = 0;
/** A point in time, for telling which of two events came first. */
export const tick = (): number => ++clock;

/**
 * The errors of one kind of action. A declined action's error shows until an action made after that decline is
 * answered. Actions that were already in the air at the decline leave it alone.
 */
export class ErrorLog {
  private entries: { text: string; at: number }[] = [];

  get texts(): string[] {
    return [...new Set(this.entries.map(e => e.text))];
  }

  /** An action made at `madeAt` was answered: accepted (`error` is null) or declined. */
  answered(madeAt: number, error: string | null): void {
    this.entries = this.entries.filter(e => e.at > madeAt);
    if (error !== null) this.entries.push({ text: error, at: tick() });
  }

  clear(): void {
    this.entries = [];
  }
}
