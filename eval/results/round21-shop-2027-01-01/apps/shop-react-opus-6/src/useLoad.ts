import { useEffect, useState } from "react";
import { messageOf } from "./format";

type Settled<T> = { status: "ready"; data: T } | { status: "failed"; message: string };
export type Load<T> = Settled<T> | { status: "loading" };

/** Asks `ask(arg)` on mount, when `arg` changes and on `retry`; only the latest ask's answer is ever shown.
 *  `ask` must be a stable function. */
export function useLoad<A, T>(ask: (arg: A) => Promise<T>, arg: A): [Load<T>, () => void] {
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ arg: A; attempt: number; result: Settled<T> } | null>(null);

  useEffect(() => {
    let current = true;
    const settle = (result: Settled<T>) => {
      if (current) setAnswer({ arg, attempt, result });
    };
    ask(arg).then(
      data => settle({ status: "ready", data }),
      (e: unknown) => settle({ status: "failed", message: messageOf(e) }),
    );
    return () => {
      current = false;
    };
  }, [ask, arg, attempt]);

  const load: Load<T> =
    answer && answer.arg === arg && answer.attempt === attempt ? answer.result : { status: "loading" };
  return [load, () => setAttempt(attempt + 1)];
}
