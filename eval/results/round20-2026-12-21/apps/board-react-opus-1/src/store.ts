/** Minimal external store base: one immutable snapshot, rebuilt on every change. */
export abstract class Store<V> {
  private listeners = new Set<() => void>();
  private snap: V | null = null;
  protected disposed = true;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): V => {
    if (this.snap === null) this.snap = this.build();
    return this.snap;
  };

  protected emit(): void {
    this.snap = this.build();
    for (const l of [...this.listeners]) l();
  }

  protected abstract build(): V;

  /** Called from an effect; safe to call again after dispose (StrictMode). */
  abstract start(): void;

  dispose(): void {
    this.disposed = true;
  }
}

export const errorMessage = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === "string" ? e : "unknown error";
