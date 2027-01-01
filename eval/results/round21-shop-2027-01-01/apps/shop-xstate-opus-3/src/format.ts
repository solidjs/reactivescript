/** an amount in cents as `$4.50` */
export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
