import * as api from "./api";
import type { Issue } from "./api";
import { nextTick } from "./util";

export type Filter = "open" | "closed";

type OpChange = { kind: "assign"; user: string } | { kind: "rename"; title: string } | { kind: "close" };
export type Op = OpChange & { seq: number; id: number; state: "pending" | "ok"; settled: number };

/** Data from the server, with the tick at which its request started. */
export type Based<T> = { data: T; tick: number };

export type IssueSnapshot = { ops: Op[]; openBase: Based<Issue[]> | null };

/**
 * An op shows over a server answer while it is pending, or when it was accepted after that answer's request
 * started (the answer may predate it). Accepted ops older than the request are already in the answer.
 */
function shows(op: Op, tick: number): boolean {
  return op.state === "pending" || op.settled > tick;
}

export function overlayIssues(base: Based<Issue[]>, ops: Op[], filter: Filter): Issue[] {
  let list = base.data;
  for (const op of ops) {
    if (!shows(op, base.tick)) continue;
    if (op.kind === "assign") {
      const user = op.user;
      list = list.map(i => (i.id === op.id ? { ...i, assignee: user } : i));
    } else if (op.kind === "rename") {
      const title = op.title;
      list = list.map(i => (i.id === op.id ? { ...i, title } : i));
    } else if (filter === "open") {
      list = list.filter(i => i.id !== op.id);
    }
  }
  return list;
}

export function overlayTitle(id: number, base: Based<{ title: string }>, ops: Op[]): string {
  let title = base.data.title;
  for (const op of ops) {
    if (op.id === id && op.kind === "rename" && shows(op, base.tick)) title = op.title;
  }
  return title;
}

export function openCount(snap: IssueSnapshot): number | null {
  return snap.openBase ? overlayIssues(snap.openBase, snap.ops, "open").length : null;
}

export function createIssueStore() {
  let snap: IssueSnapshot = { ops: [], openBase: null };
  const listeners = new Set<() => void>();
  const set = (next: IssueSnapshot) => {
    snap = next;
    for (const l of listeners) l();
  };
  const change = (seq: number, f: (op: Op) => Op | null) =>
    set({ ...snap, ops: snap.ops.flatMap(op => (op.seq === seq ? (f(op) ?? []) : [op])) });

  async function run<R>(id: number, change0: OpChange, call: () => Promise<R>, accepted: (r: R) => OpChange) {
    const seq = nextTick();
    set({ ...snap, ops: [...snap.ops, { ...change0, id, seq, state: "pending", settled: 0 }] });
    let answer: R;
    try {
      answer = await call();
    } catch (e) {
      change(seq, () => null);
      throw e;
    }
    change(seq, op => ({ ...op, ...accepted(answer), state: "ok", settled: nextTick() }) as Op);
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snap,
    setOpenBase(data: Issue[], tick: number) {
      if (!snap.openBase || tick > snap.openBase.tick) set({ ...snap, openBase: { data, tick } });
    },
    assign: (id: number, user: string) =>
      run(id, { kind: "assign", user }, () => api.assign(id, user), r => ({ kind: "assign", user: r.assignee })),
    rename: (id: number, title: string) =>
      run(id, { kind: "rename", title }, () => api.renameIssue(id, title), r => ({ kind: "rename", title: r.title })),
    close: (id: number) => run(id, { kind: "close" }, () => api.closeIssue(id), () => ({ kind: "close" })),
  };
}

export type IssueStore = ReturnType<typeof createIssueStore>;
