// A monotonic logical clock. Requests note the time they start; mutations note the time
// the server confirmed them, so a confirmed change is laid over any answer that was asked
// for before it, and left out of any answer asked for after it.
let t = 0;
export function tick(): number {
  t += 1;
  return t;
}
export function now(): number {
  return t;
}

export function message(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
