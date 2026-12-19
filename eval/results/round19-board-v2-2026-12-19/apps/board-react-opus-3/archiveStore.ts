import * as api from "./api.js";
import type { Archived } from "./api";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

type RestoreOp = { key: number; id: number; confirmedAt: number | null };

export type ArchiveState = {
  status: "loading" | "error" | "ok";
  error: string;
  items: Archived[];
  issuedAt: number;
  latest: number;
  ops: RestoreOp[];
  restoreError: string | null;
};

/** The archive as shown: the server's list without the restores not yet reflected in it. */
export function archiveView(s: ArchiveState): Archived[] {
  const hidden = new Set(s.ops.filter(op => !(op.confirmedAt !== null && s.issuedAt > op.confirmedAt)).map(op => op.id));
  return s.items.filter(a => !hidden.has(a.id));
}

export class ArchiveStore {
  private state: ArchiveState = { status: "loading", error: "", items: [], issuedAt: 0, latest: 0, ops: [], restoreError: null };
  private listeners = new Set<() => void>();
  private seq = 0;
  private opKey = 0;
  private started = false;
  private alive = false;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getSnapshot = () => this.state;

  start() {
    this.alive = true;
    if (this.started) return;
    this.started = true;
    this.load();
  }
  stop() {
    this.alive = false;
  }

  private set(next: Partial<ArchiveState>) {
    if (!this.alive) return;
    const s = { ...this.state, ...next };
    s.ops = s.ops.filter(op => !(op.confirmedAt !== null && s.issuedAt > op.confirmedAt));
    this.state = s;
    for (const fn of this.listeners) fn();
  }

  private load(showLoading = false) {
    const at = ++this.seq;
    this.set(showLoading ? { status: "loading", error: "", latest: at } : { latest: at });
    api.fetchArchived().then(
      items => {
        if (at <= this.state.issuedAt) return;
        this.set({ status: "ok", error: "", items, issuedAt: at });
      },
      (e: unknown) => {
        if (this.state.status === "ok" || at !== this.state.latest) return;
        this.set({ status: "error", error: message(e) });
      },
    );
  }

  retry() {
    this.load(true);
  }

  restore(id: number) {
    const key = ++this.opKey;
    this.set({ restoreError: null, ops: [...this.state.ops, { key, id, confirmedAt: null }] });
    api.restoreCard(id).then(
      () => {
        const at = ++this.seq;
        this.set({ ops: this.state.ops.map(o => (o.key === key ? { ...o, confirmedAt: at } : o)) });
        this.load();
      },
      (e: unknown) => {
        this.set({ restoreError: message(e), ops: this.state.ops.filter(o => o.key !== key) });
        this.load();
      },
    );
  }
}
