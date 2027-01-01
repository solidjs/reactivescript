/** An amount in cents as dollars: `$4.50`. */
export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
