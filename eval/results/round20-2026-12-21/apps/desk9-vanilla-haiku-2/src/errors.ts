/** The text to show for a failure. */
export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Calls an API function and turns a synchronous throw into a rejected promise. */
export function attempt<T>(start: () => Promise<T>): Promise<T> {
  try {
    return start();
  } catch (e) {
    return Promise.reject(e);
  }
}
