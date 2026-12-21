import * as api from "./api.js";
import type { Archived } from "./api.js";
import { Store, errorMessage } from "./store";

export interface ArchiveView {
  status: "loading" | "error" | "ok";
  error: string;
  cards: Archived[];
  restoreError: string | null;
}

interface RestoreOp {
  opId: number;
  id: number;
  confirmedAt: number | null;
}

/** Restores are an overlay on the server's list, kept until a fetch asked after their acceptance lands. */
export class ArchiveStore extends Store<ArchiveView> {
  private tick = 0;
  private nextOp = 1;
  private started = false;
  private status: ArchiveView["status"] = "loading";
  private error = "";
  private cards: Archived[] = [];
  private seq = 0;
  private latestFetch = 0;
  private ops: RestoreOp[] = [];
  private writes = 0;
  private restoreError: string | null = null;

  start(): void {
    this.disposed = false;
    if (this.started) return;
    this.started = true;
    this.load(false);
  }

  private load(background: boolean): void {
    const seq = ++this.tick;
    this.latestFetch = seq;
    api.fetchArchived().then(
      cards => {
        if (this.latestFetch !== seq) return;
        this.status = "ok";
        this.error = "";
        this.cards = cards;
        this.seq = seq;
        this.ops = this.ops.filter(op => op.confirmedAt === null || op.confirmedAt > this.seq);
        this.emit();
      },
      (e: unknown) => {
        if (this.latestFetch !== seq) return;
        if (background && this.status === "ok") return;
        this.status = "error";
        this.error = errorMessage(e);
        this.emit();
      },
    );
  }

  restore(id: number): void {
    if (!this.getSnapshot().cards.some(c => c.id === id)) return;
    this.restoreError = null;
    const op: RestoreOp = { opId: this.nextOp++, id, confirmedAt: null };
    this.ops.push(op);
    this.writes++;
    this.emit();
    api.restoreCard(id).then(
      () => {
        op.confirmedAt = ++this.tick;
        this.settled();
      },
      (e: unknown) => {
        this.ops = this.ops.filter(o => o !== op);
        this.restoreError = errorMessage(e);
        this.settled();
      },
    );
  }

  private settled(): void {
    this.writes--;
    if (this.writes === 0 && !this.disposed && this.status === "ok") {
      this.load(true);
    }
    this.emit();
  }

  protected build(): ArchiveView {
    const hidden = new Set(this.ops.map(o => o.id));
    return {
      status: this.status,
      error: this.error,
      cards: this.status === "ok" ? this.cards.filter(c => !hidden.has(c.id)) : [],
      restoreError: this.restoreError,
    };
  }
}
