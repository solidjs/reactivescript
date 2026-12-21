export type Load<T> =
  | { status: "loading" }
  | { status: "ok"; value: T }
  | { status: "error"; message: string };

export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** applies `f` to the value of a loaded state; other states pass through */
export function updateOk<T>(s: Load<T>, f: (v: T) => T): Load<T> {
  return s.status === "ok" ? { status: "ok", value: f(s.value) } : s;
}

let lastKey = 0;
/** a key unique within this session, for list rows */
export function newKey(): number {
  lastKey += 1;
  return lastKey;
}
