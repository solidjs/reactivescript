import * as api from "./api.js";
import type { Archived } from "./api.js";
import { Store, call, errorMessage } from "./store";

export type ArchiveState = {
  status: "loading" | "error" | "ready";
  error: string | null;
  /** what the server last said */
  cards: Archived[];
  /** ids whose restore is out (shown off the list) */
  restoring: number[];
  restoreError: string | null;
};

export const archiveView = (s: ArchiveState) => s.cards.filter(c => !s.restoring.includes(c.id));

export class ArchiveStore extends Store<ArchiveState> {
  private seq = 0;
  private epoch = 0;
  private dirty = false;

  constructor() {
    super({ status: "loading", error: null, cards: [], restoring: [], restoreError: null });
  }

  protected onStart() {
    this.fetch();
  }

  private fetch() {
    const req = ++this.seq;
    const epoch = this.epoch;
    const fresh = () => this.alive && this.seq === req && this.epoch === epoch;
    call(() => api.fetchArchived()).then(
      cards => {
        if (fresh()) this.set({ status: "ready", error: null, cards: Array.isArray(cards) ? cards : [] });
      },
      e => {
        if (fresh() && this.state.status !== "ready") this.set({ status: "error", error: errorMessage(e), cards: [] });
      },
    );
  }

  private settled() {
    this.epoch++;
    this.dirty = true;
    if (!this.state.restoring.length && this.dirty) {
      this.dirty = false;
      this.fetch();
    }
  }

  restore = (id: number) => {
    if (this.state.restoring.includes(id)) return;
    this.set(s => ({ restoring: [...s.restoring, id], restoreError: null }));
    const done = (patch: (s: ArchiveState) => Partial<ArchiveState>) => {
      if (!this.alive) return;
      this.set(s => ({ ...patch(s), restoring: s.restoring.filter(x => x !== id) }));
      this.settled();
    };
    call(() => api.restoreCard(id)).then(
      () => done(s => ({ cards: s.cards.filter(c => c.id !== id) })),
      e => done(() => ({ restoreError: errorMessage(e) })),
    );
  };
}
