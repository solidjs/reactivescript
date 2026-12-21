import { fetchArchived, restoreCard } from "./api.js";
import type { Archived } from "./api";
import { Store, errorMessage, type Load } from "./store";

type RestoreOp = { opId: number; cardId: number; state: "pending" | "accepted"; acceptClock: number };

export type ArchiveState = {
  list: Load<Archived[]>;
  ops: RestoreOp[];
  restoreError: string;
};

/** the archived cards as shown: the server's list less the restores laid over it */
export function archiveView(s: ArchiveState): Archived[] | null {
  if (s.list.status !== "ok") return null;
  const gone = new Set(s.ops.map(op => op.cardId));
  return s.list.data.filter(c => !gone.has(c.id));
}

export class ArchiveStore extends Store<ArchiveState> {
  private started = false;
  private opSeq = 0;
  private dirty = false;

  constructor() {
    super({ list: { status: "loading", error: "", data: [], req: 0, reqClock: 0 }, ops: [], restoreError: "" });
  }

  start = () => {
    if (this.started) return;
    this.started = true;
    this.load();
  };

  private load() {
    const req = this.nextReq();
    const reqClock = this.tick();
    const cur = this.s.list;
    this.set({ list: { ...cur, status: cur.status === "ok" ? "ok" : "loading", error: "", req, reqClock } });
    fetchArchived().then(
      data => {
        if (this.s.list.req !== req) return;
        const ops = this.s.ops.filter(op => !(op.state === "accepted" && op.acceptClock < reqClock));
        this.set({ list: { ...this.s.list, status: "ok", error: "", data }, ops });
      },
      (e: unknown) => {
        const list = this.s.list;
        if (list.req !== req || list.status === "ok") return;
        this.set({ list: { ...list, status: "error", error: errorMessage(e) } });
      },
    );
  }

  private refreshWhenIdle() {
    if (!this.dirty || this.s.ops.some(op => op.state === "pending")) return;
    this.dirty = false;
    if (this.s.list.status === "ok") this.load();
  }

  restore = (cardId: number) => {
    if (this.s.ops.some(op => op.cardId === cardId)) return;
    this.opSeq += 1;
    const opId = this.opSeq;
    this.set({ restoreError: "", ops: [...this.s.ops, { opId, cardId, state: "pending", acceptClock: 0 }] });
    restoreCard(cardId).then(
      () => {
        const acceptClock = this.tick();
        this.dirty = true;
        this.set({ ops: this.s.ops.map(op => (op.opId === opId ? { ...op, state: "accepted", acceptClock } : op)) });
        this.refreshWhenIdle();
      },
      (e: unknown) => {
        this.tick();
        this.dirty = true;
        this.set({ restoreError: errorMessage(e), ops: this.s.ops.filter(op => op.opId !== opId) });
        this.refreshWhenIdle();
      },
    );
  };
}
