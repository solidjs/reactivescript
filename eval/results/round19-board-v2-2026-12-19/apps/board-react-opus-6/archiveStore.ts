import * as api from "./api.js";
import type { Archived } from "./api";

export type ArchiveView = {
  status: "loading" | "error" | "ready";
  error: string;
  rows: Archived[];
  restoreError: string;
};

type State = { status: ArchiveView["status"]; error: string; rows: Archived[]; restoring: readonly number[]; restoreError: string };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function derive(s: State): ArchiveView {
  return {
    status: s.status,
    error: s.error,
    rows: s.status === "ready" ? s.rows.filter(r => !s.restoring.includes(r.id)) : [],
    restoreError: s.restoreError,
  };
}

/**
 * The archive page's data, one store per visit to the page. Restores are shown at once; while any is out, list
 * answers that would replace the list on screen are held back, and once all are answered the list is asked again.
 */
export class ArchiveStore {
  private state: State = { status: "loading", error: "", rows: [], restoring: [], restoreError: "" };
  private view: ArchiveView = derive(this.state);
  private listeners = new Set<() => void>();
  private alive = false;
  private token = 0;
  private writes = 0;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.view;

  private set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.view = derive(this.state);
    for (const l of this.listeners) l();
  }

  start() {
    this.alive = true;
    this.fetch();
  }
  stop() {
    this.alive = false;
  }

  private fetch() {
    const token = ++this.token;
    const current = () => this.alive && token === this.token;
    api.fetchArchived().then(
      rows => {
        if (!current()) return;
        if (this.writes > 0 && this.state.status === "ready") return;
        this.set({ status: "ready", rows, error: "" });
      },
      (e: unknown) => {
        if (!current()) return;
        if (this.state.status === "ready") return;
        this.set({ status: "error", rows: [], error: message(e) });
      },
    );
  }

  restore(id: number) {
    if (this.state.restoring.includes(id) || !this.view.rows.some(r => r.id === id)) return;
    this.writes++;
    this.set({ restoring: [...this.state.restoring, id], restoreError: "" });
    const settle = (patch: Partial<State>) => {
      this.set({ ...patch, restoring: this.state.restoring.filter(x => x !== id) });
      this.writes--;
      if (this.writes === 0) this.fetch();
    };
    api.restoreCard(id).then(
      () => {
        if (!this.alive) return;
        settle({ rows: this.state.rows.filter(r => r.id !== id) });
      },
      (e: unknown) => {
        if (!this.alive) return;
        settle({ restoreError: message(e) });
      },
    );
  }
}
