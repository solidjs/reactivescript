/** The message to show for anything a request rejected with. */
export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
