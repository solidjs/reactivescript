/** A tiny external store for useSyncExternalStore: one immutable state object, replaced on every change. */
export abstract class Store<S extends object> {
  protected state: S;
  private listeners = new Set<() => void>();
  /** false once the page using this store has gone: late answers are then dropped */
  protected alive = false;
  private started = false;

  constructor(state: S) {
    this.state = state;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.state;

  /** Called from an effect. Idempotent, so a StrictMode re-run does not ask the server twice. */
  start = () => {
    this.alive = true;
    if (!this.started) {
      this.started = true;
      this.onStart();
    }
  };

  stop = () => {
    this.alive = false;
  };

  protected abstract onStart(): void;

  protected set(patch: Partial<S> | ((s: S) => Partial<S>)) {
    const p = typeof patch === "function" ? patch(this.state) : patch;
    this.state = { ...this.state, ...p };
    for (const l of [...this.listeners]) l();
  }
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  return "something went wrong";
}

/** Calls `fn`, turning a synchronous throw into a rejected promise. */
export function call<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return Promise.resolve(fn());
  } catch (e) {
    return Promise.reject(e);
  }
}
