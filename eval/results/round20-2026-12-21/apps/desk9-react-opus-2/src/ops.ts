import type { Issue } from "./api";

export type Filter = "open" | "closed";

/** An optimistic change to an issue. `done` is the sequence number at which the server accepted it. */
export type Op = { seq: number; id: number; done: number | null } & (
  | { kind: "assign"; assignee: string }
  | { kind: "rename"; title: string }
  | { kind: "close" }
);

/** Whether an op still has to be laid over data the server answered for a request made at `at`. */
const applies = (op: Op, at: number) => op.done === null || op.done > at;

export function applyToRows(base: Issue[], filter: Filter, at: number, ops: Op[]): Issue[] {
  let rows = base;
  for (const op of ops) {
    if (!applies(op, at)) continue;
    if (op.kind === "close") {
      if (filter === "open") rows = rows.filter(r => r.id !== op.id);
    } else if (op.kind === "assign") {
      rows = rows.map(r => (r.id === op.id ? { ...r, assignee: op.assignee } : r));
    } else {
      rows = rows.map(r => (r.id === op.id ? { ...r, title: op.title } : r));
    }
  }
  return rows;
}

export function applyToTitle(id: number, title: string, at: number, ops: Op[]): string {
  let t = title;
  for (const op of ops) if (op.id === id && op.kind === "rename" && applies(op, at)) t = op.title;
  return t;
}
