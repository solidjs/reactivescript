let counter = 0;
/** A process-wide increasing number: op ids, request tokens and ordering stamps. */
export function nextSeq(): number {
  counter += 1;
  return counter;
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
