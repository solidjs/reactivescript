export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
