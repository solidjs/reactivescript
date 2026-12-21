import type { Hit, Issue } from "./api.js";

let counter = 0;
/** A process-wide, strictly increasing sequence number, used to order requests and responses. */
export function nextSeq(): number {
  counter += 1;
  return counter;
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

export type IssueOpKind = "assign" | "rename" | "close";

/** An optimistic change to an issue: pending until the server answers, then accepted (or dropped). */
export type IssueOp = {
  id: number;
  issueId: number;
  kind: IssueOpKind;
  value: string;
  status: "pending" | "accepted";
  /** sequence number at which the server accepted it */
  doneSeq: number;
};

/** A server snapshot together with the sequence number at which it was requested. */
export type Snapshot<T> = { data: T; seq: number };

/** Ops that still affect a snapshot requested at `seq`: pending ones, and accepted ones the snapshot may predate. */
export function liveOps(ops: IssueOp[], seq: number): IssueOp[] {
  return ops.filter(o => o.status === "pending" || o.doneSeq > seq);
}

export function applyOps(list: Issue[], seq: number, ops: IssueOp[], isOpenList: boolean): Issue[] {
  let out = list;
  for (const o of liveOps(ops, seq)) {
    if (o.kind === "close") {
      if (isOpenList) out = out.filter(i => i.id !== o.issueId);
    } else if (o.kind === "assign") {
      out = out.map(i => (i.id === o.issueId ? { ...i, assignee: o.value } : i));
    } else {
      out = out.map(i => (i.id === o.issueId ? { ...i, title: o.value } : i));
    }
  }
  return out;
}

export function applyTitle(title: string, issueId: number, seq: number, ops: IssueOp[]): string {
  let out = title;
  for (const o of liveOps(ops, seq)) {
    if (o.kind === "rename" && o.issueId === issueId) out = o.value;
  }
  return out;
}

export type RunIssueOp = (
  issueId: number,
  kind: IssueOpKind,
  value: string,
  call: () => Promise<string | undefined>,
  onDecline: (message: string) => void,
) => void;

/** How the help page opens: empty from its tab, or prefilled from a related hit. */
export type HelpInit = { query: string; hits: Hit[]; selected: number };
