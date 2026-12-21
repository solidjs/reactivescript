let counter = 0;
/** A process-wide monotonic counter: orders requests, mutations and their answers. */
export function nextTick(): number {
  counter += 1;
  return counter;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
