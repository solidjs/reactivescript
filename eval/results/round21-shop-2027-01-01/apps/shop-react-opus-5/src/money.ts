/** an amount in cents as `$4.50` */
export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
