let counter = 0;
/** A monotonically increasing sequence number shared by the whole app. */
export function nextSeq(): number {
  counter += 1;
  return counter;
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

export type Result<T> = { ok: true; data: T } | { ok: false; message: string };
