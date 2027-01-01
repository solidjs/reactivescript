/** an amount in cents as `$4.50` */
export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
