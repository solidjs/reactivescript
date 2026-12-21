import type { Issue } from "./api.js";
import { nextTick } from "./async";
import * as api from "./api.js";

export type Filter = "open" | "closed";
export type OpKind = "assign" | "rename" | "close";

/** An optimistic change to an issue, shown on top of what the server last answered. */
export type IssueOp = {
  seq: number;
  id: number;
  kind: OpKind;
  value: string;
  /** tick at which the server accepted it; null while in flight */
  settled: number | null;
};

/** Whether an op still has to be shown on top of data fetched at `fetchTick`. */
function applies(op: IssueOp, fetchTick: number): boolean {
  return op.settled === null || op.settled > fetchTick;
}

export function applyOps(issues: Issue[], fetchTick: number, ops: IssueOp[], filter: Filter): Issue[] {
  let out = issues;
  for (const op of ops) {
    if (!applies(op, fetchTick)) continue;
    if (op.kind === "close") {
      if (filter === "open") out = out.filter(i => i.id !== op.id);
    } else if (op.kind === "assign") {
      out = out.map(i => (i.id === op.id ? { ...i, assignee: op.value } : i));
    } else {
      out = out.map(i => (i.id === op.id ? { ...i, title: op.value } : i));
    }
  }
  return out;
}

export function applyTitle(id: number, title: string, fetchTick: number, ops: IssueOp[]): string {
  let out = title;
  for (const op of ops) {
    if (op.id === id && op.kind === "rename" && applies(op, fetchTick)) out = op.value;
  }
  return out;
}

export type RunOp = (id: number, kind: OpKind, value: string) => Promise<void>;

/** Sends an op to the server, keeping `setOps` up to date; rejects with the server's error. */
export function sendOp(
  setOps: (f: (ops: IssueOp[]) => IssueOp[]) => void,
  id: number,
  kind: OpKind,
  value: string,
): Promise<void> {
  const seq = nextTick();
  setOps(ops => [...ops, { seq, id, kind, value, settled: null }]);
  const call: Promise<string> =
    kind === "assign"
      ? api.assign(id, value).then(r => r.assignee)
      : kind === "rename"
        ? api.renameIssue(id, value).then(r => r.title)
        : api.closeIssue(id).then(() => value);
  return call.then(
    confirmed => {
      const t = nextTick();
      setOps(ops => ops.map(o => (o.seq === seq ? { ...o, value: confirmed, settled: t } : o)));
    },
    (e: unknown) => {
      setOps(ops => ops.filter(o => o.seq !== seq));
      throw e;
    },
  );
}
