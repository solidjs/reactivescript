import { useCallback, useEffect, useState } from "react";

let clock = 0;
/** A monotonic logical clock: used to order requests against settled mutations. */
export function tick(): number {
  clock += 1;
  return clock;
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

type Result<T> =
  | { key: string; startedAt: number; ok: true; data: T }
  | { key: string; startedAt: number; ok: false; error: string };

export type FetchState<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ok"; data: T; startedAt: number }
  | { status: "error"; error: string };

function makeKey(arg: unknown, epoch: number, nonce: number): string {
  return JSON.stringify([arg, epoch, nonce]);
}

/**
 * Loads `fetcher(arg)` whenever `arg`, `epoch` or a reload changes. Answers of
 * superseded requests are ignored. `arg === null` means "nothing to load".
 */
export function useFetch<A extends string | number, T>(
  fetcher: (arg: A) => Promise<T>,
  arg: A | null,
  epoch = 0,
): { state: FetchState<T>; reload: () => void; previous: { arg: A; data: T } | null; clearPrevious: () => void } {
  const [nonce, setNonce] = useState(0);
  const [result, setResult] = useState<Result<T> | null>(null);
  const [previous, setPrevious] = useState<{ arg: A; data: T } | null>(null);

  useEffect(() => {
    if (arg === null) return;
    const key = makeKey(arg, epoch, nonce);
    let live = true;
    const startedAt = tick();
    fetcher(arg).then(
      data => {
        if (!live) return;
        setResult({ key, startedAt, ok: true, data });
        setPrevious({ arg, data });
      },
      (e: unknown) => {
        if (!live) return;
        setResult({ key, startedAt, ok: false, error: errorMessage(e) });
        setPrevious(null);
      },
    );
    return () => {
      live = false;
    };
  }, [fetcher, arg, epoch, nonce]);

  const reload = useCallback(() => setNonce(n => n + 1), []);
  const clearPrevious = useCallback(() => setPrevious(null), []);

  let state: FetchState<T>;
  if (arg === null) state = { status: "idle" };
  else if (!result || result.key !== makeKey(arg, epoch, nonce)) state = { status: "loading" };
  else if (result.ok) state = { status: "ok", data: result.data, startedAt: result.startedAt };
  else state = { status: "error", error: result.error };

  return { state, reload, previous, clearPrevious };
}
