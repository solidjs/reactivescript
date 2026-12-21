/** The message to show for a rejected request. */
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
