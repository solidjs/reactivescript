import { useEffect, useState } from "react";
import { messageOf } from "./shop.js";

type Load<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };

/** Asks `load(arg)` when shown, when `arg` changes and on `retry`; only the latest ask's answer counts. */
export function useLoad<A, T>(load: (arg: A) => Promise<T>, arg: A): [Load<T>, retry: () => void] {
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ arg: A; attempt: number; result: Load<T> } | null>(null);

  useEffect(() => {
    let current = true;
    const settle = (result: Load<T>) => {
      if (current) setAnswer({ arg, attempt, result });
    };
    load(arg).then(
      data => settle({ status: "ready", data }),
      (error: unknown) => settle({ status: "error", message: messageOf(error) }),
    );
    return () => {
      current = false;
    };
  }, [load, arg, attempt]);

  const result: Load<T> = answer && answer.arg === arg && answer.attempt === attempt ? answer.result : { status: "loading" };
  return [result, () => setAttempt(attempt + 1)];
}
