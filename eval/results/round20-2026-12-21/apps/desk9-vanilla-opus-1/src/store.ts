// App-wide issue state: the last open-issue answer (for the tab count) and the
// optimistic changes still in flight. It outlives the issues page, so the count and
// server outcomes stay right while another page is open.
import type { Issue } from "./api.js";

type Pending<T> = { seq: number; value: T };

let seq = 0;
export const nextSeq = (): number => ++seq;

/** the last loaded list of open issues, or null until it has loaded once */
let openBase: Issue[] | null = null;
const assigning = new Map<number, Pending<string>[]>();
const renaming = new Map<number, Pending<string>[]>();
const closing = new Map<number, number>();

const listeners = new Set<() => void>();
export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function notify(): void {
  for (const fn of [...listeners]) fn();
}

export function setOpenBase(list: Issue[]): void {
  openBase = list.map(i => ({ ...i }));
}
export function hasOpenBase(): boolean {
  return openBase !== null;
}

export function isClosing(id: number): boolean {
  return (closing.get(id) ?? 0) > 0;
}

/** the open issues as shown: the last answer without the issues being closed */
export function visibleOpen(): Issue[] {
  return (openBase ?? []).filter(i => !isClosing(i.id)).map(display);
}

export function openCount(): number | null {
  return openBase === null ? null : visibleOpen().length;
}

/** an issue with its pending assignee and title */
export function display(i: Issue): Issue {
  const a = assigning.get(i.id);
  const r = renaming.get(i.id);
  return {
    id: i.id,
    title: r && r.length ? r[r.length - 1].value : i.title,
    assignee: a && a.length ? a[a.length - 1].value : i.assignee,
  };
}

export function displayTitle(id: number, title: string): string {
  const r = renaming.get(id);
  return r && r.length ? r[r.length - 1].value : title;
}

function push<T>(m: Map<number, Pending<T>[]>, id: number, p: Pending<T>): void {
  const list = m.get(id) ?? [];
  list.push(p);
  m.set(id, list);
}
function drop<T>(m: Map<number, Pending<T>[]>, id: number, s: number): void {
  const list = (m.get(id) ?? []).filter(p => p.seq !== s);
  if (list.length) m.set(id, list);
  else m.delete(id);
}

type BaseUpdater = (id: number, change: Partial<Issue>) => void;
const baseUpdaters = new Set<BaseUpdater>();
/** pages holding their own copies of issues register here to hear accepted changes */
export function onBaseChange(fn: BaseUpdater): () => void {
  baseUpdaters.add(fn);
  return () => baseUpdaters.delete(fn);
}
function updateBase(id: number, change: Partial<Issue>): void {
  if (openBase) openBase = openBase.map(i => (i.id === id ? { ...i, ...change } : i));
  for (const fn of [...baseUpdaters]) fn(id, change);
}

export function beginAssign(id: number, user: string): number {
  const s = nextSeq();
  push(assigning, id, { seq: s, value: user });
  return s;
}
export function endAssign(id: number, s: number, accepted: string | null): void {
  drop(assigning, id, s);
  if (accepted !== null) updateBase(id, { assignee: accepted });
}

export function beginRename(id: number, title: string): number {
  const s = nextSeq();
  push(renaming, id, { seq: s, value: title });
  return s;
}
export function endRename(id: number, s: number, accepted: string | null): void {
  drop(renaming, id, s);
  if (accepted !== null) updateBase(id, { title: accepted });
}

export function beginClose(id: number): void {
  closing.set(id, (closing.get(id) ?? 0) + 1);
}
export function endClose(id: number, accepted: boolean): void {
  const n = (closing.get(id) ?? 0) - 1;
  if (n > 0) closing.set(id, n);
  else closing.delete(id);
  if (accepted && openBase) openBase = openBase.filter(i => i.id !== id);
}
