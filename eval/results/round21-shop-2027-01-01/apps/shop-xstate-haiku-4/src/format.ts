/** an amount in cents as the brief writes it: `$4.50` */
export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

/** the text of an error, whatever was thrown */
export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
