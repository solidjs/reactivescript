/** The outcome of a request: the value, or the message of the error it failed with. */
export type Loaded<T> = { ok: true; value: T } | { ok: false; error: string };

export function ok<T>(value: T): Loaded<T> {
  return { ok: true, value };
}

export function fail<T>(error: string): Loaded<T> {
  return { ok: false, error };
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
