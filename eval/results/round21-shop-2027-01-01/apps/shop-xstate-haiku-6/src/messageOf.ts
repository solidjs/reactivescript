/** The text an error shows in the app: an `Error`'s message, whatever else was thrown as text. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** An amount in cents as the brief writes it: `450` is `$4.50`. */
export function usd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
