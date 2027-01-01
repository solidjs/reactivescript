import { useEffect, useState } from "react";

export type Loaded<T> = { data: T } | { error: string };

/**
 * What `load` answered, or null while it loads. `load` must be stable. Another `version` asks again and keeps
 * what is there until the new answer arrives (also if that fails). To start over, remount with another `key`.
 */
export function useLoad<T>(load: () => Promise<T>, version = 0): Loaded<T> | null {
  const [answer, setAnswer] = useState<Loaded<T> | null>(null);
  useEffect(() => {
    let current = true;
    load().then(
      data => { if (current) setAnswer({ data }); },
      (e: unknown) => {
        if (!current) return;
        const error = e instanceof Error ? e.message : String(e);
        setAnswer(before => (before && "data" in before ? before : { error }));
      },
    );
    return () => { current = false; };
  }, [load, version]);
  return answer;
}
