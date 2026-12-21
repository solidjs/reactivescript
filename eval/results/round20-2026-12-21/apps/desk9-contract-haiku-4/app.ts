import * as api from './src/api.js';
import type { Answer, Overlay, Result, Sources, Write } from './app.contract.d.ts';

export const grants = '';

type Issue = Result<'loadIssues'>[number];
type Detail = Result<'loadDetail'>;
type Comment = Result<'loadComments'>[number];
type Hit = Result<'findHits'>[number];
type HelpItem = Result<'loadItem'>;
type Settings = Result<'loadSettings'>;
type Ack = Result<'assignIssue'>;
type SettingsAck = Result<'saveSettings'>;

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// A write's reply: the server accepted it, or declined it with a message. Nothing is thrown past here,
// so the view reads the message from the reply and the declined write drops out of the overlay.
const ack = (id: number, run: Promise<unknown>): Promise<Ack> =>
  run.then((): Ack => ({ ok: true, error: '', id }), (e): Ack => ({ ok: false, error: errorText(e), id }));

const sources: Sources = {
  loadIssues: ([filter]) => api.fetchIssues(filter as 'open' | 'closed').then((rows) =>
    rows.map((i): Issue => ({ id: i.id, title: i.title, assignee: i.assignee ?? '' }))),
  loadDetail: ([id]) => api.fetchIssue(id).then((d): Detail => (d
    ? { found: true, id: d.id, title: d.title, body: d.body }
    : { found: false, id, title: '', body: '' })),
  loadComments: ([id]) => api.fetchComments(id).then((rows) =>
    rows.map((c): Comment => ({ author: c.author, text: c.text, sending: false }))),
  loadLabels: ([id]) => api.fetchLabels(id),
  findHits: ([q]) => api.search(q).then((hits) => hits.map((h): Hit => ({ id: h.id, name: h.name }))),
  loadItem: ([id]) => api.fetchItem(id).then((item): HelpItem => (item
    ? { found: true, id: item.id, name: item.name, blurb: item.blurb }
    : { found: false, id, name: '', blurb: '' })),
  loadSettings: () => api.loadSettings().then((s): Settings => ({ name: s.name, theme: s.theme, density: s.density })),

  assignIssue: ([id, user]) => ack(id, api.assign(id, user)),
  retitleIssue: ([id, title]) => ack(id, api.renameIssue(id, title)),
  closeIssue: ([id]) => ack(id, api.closeIssue(id)),
  rowAction: ([kind, id, user]) => ack(id, kind === 'assign' ? api.assign(id, user) : api.closeIssue(id)),
  postComment: ([id, author, text]) => ack(id, api.addComment(id, author, text)),
  labelChange: ([kind, id, label]) => ack(id, kind === 'add' ? api.addLabel(id, label) : api.removeLabel(id, label)),
  saveSettings: ([s]) => api.saveSettings({ name: s.name, theme: s.theme as 'light' | 'dark', density: s.density as 'comfortable' | 'compact' })
    .then((r): SettingsAck => ({ ok: true, error: '', name: r.name, theme: r.theme, density: r.density }),
      (e): SettingsAck => ({ ok: false, error: errorText(e), name: '', theme: '', density: '' })),
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// ---- Overlays: each write shows over the resources it refreshes, until the server's answer has it. ----

// A declined write (its reply says not ok) shows nothing: the resource goes back to what it was.
const declined = (w: Write): boolean => (w.reply as unknown as { ok?: boolean } | undefined)?.ok === false;

type IssueChange = { kind: 'assign' | 'rename' | 'close'; id: number; value: string };
const issueChange = (w: Write): IssueChange | undefined => {
  const a = w.args as unknown as unknown[];
  switch (w.source) {
    case 'assignIssue': return { kind: 'assign', id: a[0] as number, value: a[1] as string };
    case 'retitleIssue': return { kind: 'rename', id: a[0] as number, value: a[1] as string };
    case 'closeIssue': return { kind: 'close', id: a[0] as number, value: '' };
    case 'rowAction': return a[0] === 'assign'
      ? { kind: 'assign', id: a[1] as number, value: a[2] as string }
      : { kind: 'close', id: a[1] as number, value: '' };
    default: return undefined;
  }
};

// The open or closed list: an assignment or rename shows on its row; a close takes the row out of the open list.
const overlayIssues = (filter: string, answer: Issue[], writes: readonly Write[]): Issue[] => {
  let shown = answer.map((i) => ({ ...i }));
  for (const w of writes) {
    const c = issueChange(w);
    if (!c || declined(w)) continue;
    if (c.kind === 'close' && filter !== 'open') continue;
    if (w.answered) {
      const reflected = c.kind === 'close'
        ? !answer.some((i) => i.id === c.id)
        : answer.some((i) => i.id === c.id && (c.kind === 'assign' ? i.assignee === c.value : i.title === c.value));
      if (reflected) continue;
      w.keep();
    }
    shown = shown.flatMap((i): Issue[] => {
      if (i.id !== c.id) return [i];
      if (c.kind === 'close') return [];
      return [c.kind === 'assign' ? { ...i, assignee: c.value } : { ...i, title: c.value }];
    });
  }
  return shown;
};

// The open issue's detail: a rename shows in its heading.
const overlayDetail = (id: number, answer: Detail, writes: readonly Write[]): Detail => {
  let shown = { ...answer };
  for (const w of writes) {
    if (w.source !== 'retitleIssue' || declined(w)) continue;
    const [wid, title] = w.args as unknown as [number, string];
    if (wid !== id || !shown.found) continue;
    if (w.answered) {
      if (answer.title === title) continue;
      w.keep();
    }
    shown = { ...shown, title };
  }
  return shown;
};

// The issue's labels: an add appends, a remove takes out, each until the answer has it.
const overlayLabels = (id: number, answer: string[], writes: readonly Write[]): string[] => {
  let shown = [...answer];
  for (const w of writes) {
    if (w.source !== 'labelChange' || declined(w)) continue;
    const [kind, wid, label] = w.args as unknown as [string, number, string];
    if (wid !== id) continue;
    if (w.answered) {
      const reflected = kind === 'add' ? answer.includes(label) : !answer.includes(label);
      if (reflected) continue;
      w.keep();
    }
    shown = kind === 'add'
      ? (shown.includes(label) ? shown : [...shown, label])
      : shown.filter((l) => l !== label);
  }
  return shown;
};

// The issue's comments: a post shows at once, marked as sending until its reply lands.
const overlayComments = (id: number, answer: Comment[], writes: readonly Write[]): Comment[] => {
  let shown = [...answer];
  for (const w of writes) {
    if (w.source !== 'postComment' || declined(w)) continue;
    const [wid, author, text] = w.args as unknown as [number, string, string];
    if (wid !== id) continue;
    if (w.answered) {
      if (answer.some((c) => c.author === author && c.text === text)) continue;
      w.keep();
    }
    shown = [...shown, { author, text, sending: w.reply === undefined }];
  }
  return shown;
};

// The settings: a save shows its values at once, and the server's values once it has answered.
const overlaySettings = (answer: Settings, writes: readonly Write[]): Settings => {
  let shown = answer;
  for (const w of writes) {
    if (w.source !== 'saveSettings' || declined(w)) continue;
    const [sent] = w.args as unknown as [Settings];
    const r = w.reply as unknown as SettingsAck | undefined;
    const value: Settings = r ? { name: r.name, theme: r.theme, density: r.density } : sent;
    if (w.answered) {
      if (answer.name === value.name && answer.theme === value.theme && answer.density === value.density) continue;
      w.keep();
    }
    shown = value;
  }
  return shown;
};

export const overlay: Overlay = (source, args, answer, writes) => {
  const a = args as unknown as unknown[];
  const ws = writes as readonly Write[];
  switch (source) {
    case 'loadIssues': return overlayIssues(a[0] as string, answer as unknown as Issue[], ws) as never;
    case 'loadDetail': return overlayDetail(a[0] as number, answer as unknown as Detail, ws) as never;
    case 'loadLabels': return overlayLabels(a[0] as number, answer as unknown as string[], ws) as never;
    case 'loadComments': return overlayComments(a[0] as number, answer as unknown as Comment[], ws) as never;
    case 'loadSettings': return overlaySettings(answer as unknown as Settings, ws) as never;
    default: return undefined;
  }
};
