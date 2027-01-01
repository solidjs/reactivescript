/** an amount in cents as it is shown: `$4.50` */
export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
