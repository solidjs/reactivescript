// The desk's sources. Each read calls the backend in src/api.js and says which writes it already has: the writes
// whose reply landed before it was asked (`covers`). Each write calls the backend and keeps its outcome here, by its
// send number, for `settled` to report. The `shown…` functions lay the writes still out over an answer, so a write
// shows at once and until an answer has it.
import * as api from './src/api.js';

/** one write the page sent, as app.contract keeps it: its send number, kind, issue and arguments */
type Write = { n: number; kind: string; id: number; a: string; b: string; c: string };
/** a write's outcome: whether the server accepted it, and its reply's fields */
type Outcome = { n: number; ok: boolean; a: string; b: string; c: string };

const outcomes = new Map<number, Outcome>();
const kindOf = new Map<number, string>();

async function write(kind: string, n: number, call: Promise<{ a?: string; b?: string; c?: string }>) {
  kindOf.set(n, kind);
  try {
    const r = await call;
    const o = { n, ok: true, a: r.a ?? '', b: r.b ?? '', c: r.c ?? '' };
    outcomes.set(n, o);
    return o;
  } catch (e) {
    outcomes.set(n, { n, ok: false, a: '', b: '', c: '' });
    throw e;
  }
}
const landed = () => [...outcomes.keys()];

type Row = { id: number; title: string; assignee: string | null };
type Comment = { author: string; text: string; sending: boolean };
type Settings = { name: string; theme: string; density: string; saving: boolean };

export async function fetchIssues(filter: string) {
  const covers = landed();
  const rows = await api.fetchIssues(filter as 'open' | 'closed');
  return { loaded: true, rows: rows.map((r) => ({ id: r.id, title: r.title, assignee: r.assignee })), covers };
}
export async function fetchIssue(id: number) {
  const covers = landed();
  const d = await api.fetchIssue(id);
  return d ? { found: true, title: d.title, body: d.body, covers } : { found: false, title: '', body: '', covers };
}
export async function fetchComments(id: number) {
  const covers = landed();
  return { rows: (await api.fetchComments(id)).map((c) => ({ author: c.author, text: c.text, sending: false })), covers };
}
export async function fetchLabels(id: number) {
  const covers = landed();
  return { rows: await api.fetchLabels(id), covers };
}
export async function search(q: string) {
  return (await api.search(q)).map((h) => ({ id: h.id, name: h.name }));
}
export async function fetchItem(id: number) {
  const item = await api.fetchItem(id);
  return item ? { found: true, name: item.name, blurb: item.blurb } : { found: false, name: '', blurb: '' };
}
export async function loadSettings() {
  const covers = landed();
  const s = await api.loadSettings();
  return { name: s.name, theme: s.theme, density: s.density, saving: false, covers };
}
/** the writes of one kind that have answered, refreshed by each reply of that kind */
export function settled(kind: string): Outcome[] {
  return [...outcomes.values()].filter((o) => kindOf.get(o.n) === kind);
}

export const assign = (n: number, id: number, user: string) => write('assign', n, api.assign(id, user).then((r) => ({ a: r.assignee })));
export const renameIssue = (n: number, id: number, title: string) => write('rename', n, api.renameIssue(id, title).then((r) => ({ a: r.title })));
export const closeIssue = (n: number, id: number) => write('close', n, api.closeIssue(id).then(() => ({})));
export const addComment = (n: number, id: number, author: string, text: string) => write('comment', n, api.addComment(id, author, text).then((c) => ({ a: c.author, b: c.text })));
export const addLabel = (n: number, id: number, label: string) => write('label', n, api.addLabel(id, label).then(() => ({})));
export const removeLabel = (n: number, id: number, label: string) => write('label', n, api.removeLabel(id, label).then(() => ({})));
export const saveSettings = (n: number, name: string, theme: string, density: string) =>
  write('save', n, api.saveSettings({ name, theme: theme as 'light' | 'dark', density: density as 'comfortable' | 'compact' }).then((s) => ({ a: s.name, b: s.theme, c: s.density })));

/** the writes laid over an answer: not declined, and not in the answer already; with their replies */
function out(writes: Write[], done: Outcome[], covers: number[]) {
  const by = new Map(done.map((o) => [o.n, o]));
  return writes.filter((w) => !covers.includes(w.n) && by.get(w.n)?.ok !== false).map((w) => ({ w, reply: by.get(w.n) }));
}

export function shownIssues(filter: string, answer: { loaded: boolean; rows: Row[]; covers: number[] }, writes: Write[], done: Outcome[]) {
  let rows = answer.rows;
  for (const { w } of out(writes, done, answer.covers)) {
    if (w.kind === 'assign') rows = rows.map((r) => (r.id === w.id ? { ...r, assignee: w.a } : r));
    if (w.kind === 'rename') rows = rows.map((r) => (r.id === w.id ? { ...r, title: w.a } : r));
    if (w.kind === 'close' && filter === 'open') rows = rows.filter((r) => r.id !== w.id);
  }
  return { loaded: answer.loaded, rows };
}
shownIssues.pure = true;

export function shownTitle(id: number, answer: { title: string; covers: number[] }, writes: Write[], done: Outcome[]): string {
  let title = answer.title;
  for (const { w } of out(writes, done, answer.covers)) if (w.kind === 'rename' && w.id === id) title = w.a;
  return title;
}
shownTitle.pure = true;

export function shownComments(id: number, answer: { rows: Comment[]; covers: number[] }, writes: Write[], done: Outcome[]): Comment[] {
  const rows = [...answer.rows];
  for (const { w, reply } of out(writes, done, answer.covers)) {
    if (w.kind === 'comment' && w.id === id) rows.push({ author: w.a, text: w.b, sending: reply === undefined });
  }
  return rows;
}
shownComments.pure = true;

export function shownLabels(id: number, answer: { rows: string[]; covers: number[] }, writes: Write[], done: Outcome[]): string[] {
  let shown = answer.rows;
  for (const { w } of out(writes, done, answer.covers)) {
    if (w.id !== id) continue;
    if (w.kind === 'addLabel' && !shown.includes(w.a)) shown = [...shown, w.a];
    if (w.kind === 'removeLabel') shown = shown.filter((l) => l !== w.a);
  }
  return shown;
}
shownLabels.pure = true;

export function shownSettings(answer: Settings & { covers: number[] }, writes: Write[], done: Outcome[]): Settings {
  let shown: Settings = { name: answer.name, theme: answer.theme, density: answer.density, saving: false };
  for (const { w, reply } of out(writes, done, answer.covers)) {
    if (w.kind !== 'save') continue;
    shown = reply ? { name: reply.a, theme: reply.b, density: reply.c, saving: false } : { name: w.a, theme: w.b, density: w.c, saving: true };
  }
  return shown;
}
shownSettings.pure = true;
