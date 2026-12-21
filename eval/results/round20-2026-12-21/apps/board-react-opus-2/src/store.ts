// Small external store base: immutable snapshots, subscribe for useSyncExternalStore.
export type Load<T> = {
  status: "loading" | "error" | "ok";
  error: string;
  data: T;
  /** id of the latest request; older answers are ignored */
  req: number;
  /** logical time the latest request was sent */
  reqClock: number;
};

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

export class Store<S> {
  protected s: S;
  private listeners = new Set<() => void>();
  /** logical clock, ticks on every request sent and every write settled */
  protected clock = 0;
  protected seq = 0;

  constructor(initial: S) {
    this.s = initial;
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getSnapshot = (): S => this.s;

  protected set(patch: Partial<S>): void {
    this.s = { ...this.s, ...patch };
    for (const fn of this.listeners) fn();
  }

  protected tick(): number {
    this.clock += 1;
    return this.clock;
  }

  protected nextReq(): number {
    this.seq += 1;
    return this.seq;
  }
}
