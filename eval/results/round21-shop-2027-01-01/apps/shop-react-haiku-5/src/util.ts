/** an amount in cents as the brief writes it: `$4.50` */
export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** what a page's list shows while it loads, when it fails, and once it has arrived */
export type Loaded<T> =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; value: T };
