import { useEffect, useState } from "react";

let tick = 0;
/** A monotonic counter used to order requests and their answers. Call only from effects and handlers. */
export function nextTick(): number {
  tick += 1;
  return tick;
}

export function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

export type Loaded<T> =
  | { status: "loading" }
  | { status: "ok"; data: T; tick: number }
  | { status: "error"; error: string };

/**
 * Runs `fn(arg)` whenever `arg` or `nonce` changes and returns the answer for the current
 * request only: answers to superseded requests are dropped, and until the current request
 * answers the state is "loading". `null` as `arg` means nothing to load.
 */
export function useAsync<A extends string | number, T>(
  fn: (a: A) => Promise<T>,
  arg: A | null,
  nonce = 0,
): Loaded<T> | null {
  const key = arg === null ? null : JSON.stringify([arg, nonce]);
  const [res, setRes] = useState<{ key: string; value: Loaded<T> } | null>(null);

  useEffect(() => {
    if (arg === null || key === null) return;
    let live = true;
    const t = nextTick();
    fn(arg).then(
      data => {
        if (live) setRes({ key, value: { status: "ok", data, tick: t } });
      },
      (e: unknown) => {
        if (live) setRes({ key, value: { status: "error", error: errMsg(e) } });
      },
    );
    return () => {
      live = false;
    };
  }, [fn, arg, key]);

  if (key === null) return null;
  if (res !== null && res.key === key) return res.value;
  return { status: "loading" };
}
