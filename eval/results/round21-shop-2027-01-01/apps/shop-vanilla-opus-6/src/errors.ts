let clock = 0;
/** the moment something happened, for comparing with other moments */
export const now = (): number => ++clock;

/**
 * The errors of declined actions. An error stays until an action made after its decline is answered: accepted, the error
 * is gone; declined, the new error takes its place. An action made before the decline leaves it alone.
 */
export class Errors {
  private shown = new Map<string, { text: string; at: number }>();

  accepted(madeAt: number): void {
    for (const [kind, e] of this.shown) if (e.at < madeAt) this.shown.delete(kind);
  }
  declined(madeAt: number, text: string, kind = ""): void {
    this.accepted(madeAt);
    this.shown.set(kind, { text, at: now() });
  }
  clear(): void { this.shown.clear(); }
  text(kind = ""): string | null { return this.shown.get(kind)?.text ?? null; }
}
