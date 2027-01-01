/** an amount in cents as the brief writes it: `$4.50` */
export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
