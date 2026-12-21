// The archive page's state: the server's list plus this page's restores on top (see boardStore.ts for the model).
import * as api from "./api.js";
import type { Archived } from "./api";
import { messageOf, type Status } from "./boardStore";

interface RestoreOp { seq: number; id: number; state: "pending" | "accepted"; acceptedAt: number }

export interface ArchiveState {
  status: Status;
  items: Archived[];
  error: string;
  baseAt: number;
  latestAt: number;
  ops: RestoreOp[];
  restoreError: string | null;
}

export interface ArchiveView { status: Status; error: string; items: Archived[]; restoreError: string | null }

export function deriveArchive(s: ArchiveState): ArchiveView {
  const hidden = new Set(s.ops.filter(o => o.state === "pending" || o.acceptedAt > s.baseAt).map(o => o.id));
  return { status: s.status, error: s.error, items: s.items.filter(i => !hidden.has(i.id)), restoreError: s.restoreError };
}

export class ArchiveStore {
  private state: ArchiveState = { status: "loading", items: [], error: "", baseAt: 0, latestAt: 0, ops: [], restoreError: null };
  private clock = 0;
  private started = false;
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  getSnapshot = () => this.state;

  private set(fn: (s: ArchiveState) => ArchiveState) {
    let next = fn(this.state);
    if (!next.ops.some(o => o.state === "pending") && next.ops.some(o => o.acceptedAt <= next.baseAt)) {
      next = { ...next, ops: next.ops.filter(o => o.acceptedAt > next.baseAt) };
    }
    this.state = next;
    for (const l of this.listeners) l();
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.fetch(true);
  }

  retry() {
    this.fetch(true);
  }

  private fetch(showLoading: boolean) {
    const at = ++this.clock;
    this.set(s => (showLoading && s.status !== "ok" ? { ...s, status: "loading", error: "", latestAt: at } : { ...s, latestAt: at }));
    api.fetchArchived().then(
      items => this.set(s => (at <= s.baseAt ? s : { ...s, status: "ok", items, error: "", baseAt: at })),
      err => this.set(s => (s.status === "ok" || s.latestAt !== at ? s : { ...s, status: "error", error: messageOf(err) })),
    );
  }

  private refresh() {
    if (!this.state.ops.some(o => o.state === "pending")) this.fetch(false);
  }

  restore(id: number) {
    const seq = ++this.clock;
    this.set(s => ({ ...s, restoreError: null, ops: [...s.ops, { seq, id, state: "pending", acceptedAt: 0 }] }));
    api.restoreCard(id).then(
      () => {
        const at = ++this.clock;
        this.set(s => ({ ...s, ops: s.ops.map(o => (o.seq === seq ? { ...o, state: "accepted", acceptedAt: at } : o)) }));
        this.refresh();
      },
      err => {
        this.set(s => ({ ...s, restoreError: messageOf(err), ops: s.ops.filter(o => o.seq !== seq) }));
        this.refresh();
      },
    );
  }
}
