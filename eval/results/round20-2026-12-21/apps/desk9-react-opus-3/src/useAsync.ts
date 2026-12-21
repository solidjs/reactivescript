import { useCallback, useEffect, useState } from "react";
import { message, now } from "./clock";

export type AsyncState<T> =
  | { status: "loading" }
  | { status: "ok"; data: T; since: number }
  | { status: "error"; error: string };

type Stored<T> = { fn: () => Promise<T>; nonce: number; state: AsyncState<T> };

const LOADING = { status: "loading" } as const;

/**
 * Runs `fn` whenever its identity changes (callers memoise it on its inputs) or `retry` is
 * called. Only the answer to the latest call is ever shown; older answers are dropped.
 */
export function useAsync<T>(fn: (() => Promise<T>) | null): [AsyncState<T>, () => void] {
  const [nonce, setNonce] = useState(0);
  const [stored, setStored] = useState<Stored<T> | null>(null);

  useEffect(() => {
    if (!fn) return;
    let live = true;
    const since = now();
    fn().then(
      data => {
        if (live) setStored({ fn, nonce, state: { status: "ok", data, since } });
      },
      (e: unknown) => {
        if (live) setStored({ fn, nonce, state: { status: "error", error: message(e) } });
      },
    );
    return () => {
      live = false;
    };
  }, [fn, nonce]);

  const retry = useCallback(() => setNonce(n => n + 1), []);
  const state: AsyncState<T> =
    stored && stored.fn === fn && stored.nonce === nonce ? stored.state : LOADING;
  return [state, retry];
}
