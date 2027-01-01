import { useEffect, useState } from "react";
import { messageOf } from "./shop";

export type Load<T> = { status: "loading" } | { status: "failed"; message: string } | { status: "ready"; data: T };

/**
 * Loads `fetcher(arg)` when the component opens. When `arg` changes it loads again, keeping what it has until then (a
 * component that should start over takes a `key` instead). `fetcher` must be the same function on every render.
 */
export function useLoad<A, T>(fetcher: (arg: A) => Promise<T>, arg: A) {
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<Load<T>>({ status: "loading" });
  useEffect(() => {
    let current = true;
    fetcher(arg).then(
      data => {
        if (current) setLoad({ status: "ready", data });
      },
      (error: unknown) => {
        if (current) setLoad(had => (had.status === "ready" ? had : { status: "failed", message: messageOf(error) }));
      },
    );
    return () => {
      current = false;
    };
  }, [fetcher, arg, attempt]);
  const retry = () => {
    setLoad({ status: "loading" });
    setAttempt(n => n + 1);
  };
  return { load, retry };
}
