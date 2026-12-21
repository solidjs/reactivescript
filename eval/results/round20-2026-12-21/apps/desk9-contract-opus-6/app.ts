// The issue desk's data module: each source calls the backend's API (src/api.js) and
// answers exactly its declared shape. A rejection from the API is let through, so the
// view's `failure(x).message` is the server's message. `overlay` lays each write that
// has not yet been confirmed by a later read over the resource it changes.
import type { Answer, Overlay, Result, Sources, Write } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Issue = Result<'fetchIssueList'>[number];
type Comment = Result<'fetchCommentList'>[number];
type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';

const issueRow = (i: { id: number; title: string; assignee: string | null }): Issue =>
  ({ id: i.id, title: i.title, assignee: i.assignee ?? '' });

const toTheme = (t: string): Theme => (t === 'dark' ? 'dark' : 'light');
const toDensity = (d: string): Density => (d === 'compact' ? 'compact' : 'comfortable');
const settingsOf = (s: { name: string; theme: string; density: string }): Result<'loadSettings'> =>
  ({ name: s.name, theme: s.theme, density: s.density });

const sources: Sources = {
  fetchIssueList: async ([filter]) =>
    (await api.fetchIssues(filter === 'closed' ? 'closed' : 'open')).map(issueRow),
  fetchIssueDetail: async ([id]): Promise<Result<'fetchIssueDetail'>> => {
    const d = await api.fetchIssue(id);
    return d ? { found: true, id: d.id, title: d.title, body: d.body } : { found: false, id, title: '', body: '' };
  },
  fetchCommentList: async ([id]) =>
    (await api.fetchComments(id)).map((c): Comment => ({ author: c.author, text: c.text, sending: false })),
  fetchLabelList: async ([id]): Promise<Result<'fetchLabelList'>> => ({ labels: [...(await api.fetchLabels(id))] }),
  searchRelated: async ([title]) => (await api.search(title)).map((h) => ({ id: h.id, name: h.name })),

  assignIssue: async ([id, user]): Promise<Result<'assignIssue'>> => { await api.assign(id, user); return { ok: true }; },
  renameIssue: async ([id, title]): Promise<Result<'renameIssue'>> => { await api.renameIssue(id, title); return { ok: true }; },
  closeIssue: async ([id]): Promise<Result<'closeIssue'>> => { await api.closeIssue(id); return { ok: true }; },
  rowAction: async ([kind, id, user]): Promise<Result<'rowAction'>> => {
    if (kind === 'close') await api.closeIssue(id);
    else await api.assign(id, user);
    return { ok: true };
  },
  postComment: async ([id, author, text]): Promise<Result<'postComment'>> => {
    const c = await api.addComment(id, author, text);
    return { author: c.author, text: c.text, sending: false };
  },
  changeLabel: async ([kind, id, label]): Promise<Result<'changeLabel'>> => {
    const labels = kind === 'remove' ? await api.removeLabel(id, label) : await api.addLabel(id, label);
    return { labels: [...labels] };
  },

  searchHelp: async ([q, gen]): Promise<Result<'searchHelp'>> =>
    ({ gen, q, hits: (await api.search(q)).map((h) => ({ id: h.id, name: h.name })) }),
  fetchHelpItem: async ([id]): Promise<Result<'fetchHelpItem'>> => {
    const it = await api.fetchItem(id);
    return it ? { found: true, id: it.id, name: it.name, blurb: it.blurb } : { found: false, id, name: '', blurb: '' };
  },

  loadSettings: async () => settingsOf(await api.loadSettings()),
  saveSettings: async ([s]) =>
    settingsOf(await api.saveSettings({ name: s.name, theme: toTheme(s.theme), density: toDensity(s.density) })),
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// --- Optimistic writes -------------------------------------------------------------

function overlayIssues(filter: string, answer: Issue[], writes: readonly Write[]): Issue[] {
  let shown = answer.map((i) => ({ ...i }));
  for (const w of writes) {
    if (w.answered) continue; // a read asked after the reply shows the server's truth
    if (w.source === 'assignIssue') {
      const [id, user] = w.args;
      shown = shown.map((i) => (i.id === id ? { ...i, assignee: user } : i));
    } else if (w.source === 'renameIssue') {
      const [id, title] = w.args;
      shown = shown.map((i) => (i.id === id ? { ...i, title } : i));
    } else if (w.source === 'closeIssue') {
      const [id] = w.args;
      if (filter === 'open') shown = shown.filter((i) => i.id !== id);
    } else if (w.source === 'rowAction') {
      const [kind, id, user] = w.args;
      if (kind === 'close') {
        if (filter === 'open') shown = shown.filter((i) => i.id !== id);
      } else {
        shown = shown.map((i) => (i.id === id ? { ...i, assignee: user } : i));
      }
    }
  }
  return shown;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'fetchIssueList') {
    const [filter] = args as [string];
    return overlayIssues(filter, answer as Issue[], writes) as never;
  }
  if (source === 'fetchIssueDetail') {
    const [id] = args as [number];
    let shown = { ...(answer as Result<'fetchIssueDetail'>) };
    for (const w of writes) {
      if (w.answered || w.source !== 'renameIssue') continue;
      const [wid, title] = w.args;
      if (wid === id && shown.found) shown = { ...shown, title };
    }
    return shown as never;
  }
  if (source === 'fetchCommentList') {
    const [id] = args as [number];
    const shown = [...(answer as Comment[])];
    for (const w of writes) {
      if (w.answered || w.source !== 'postComment') continue;
      const [wid, author, text] = w.args;
      if (wid !== id) continue;
      shown.push(w.reply
        ? { author: w.reply.author, text: w.reply.text, sending: false }
        : { author, text, sending: true });
    }
    return shown as never;
  }
  if (source === 'fetchLabelList') {
    const [id] = args as [number];
    let labels = [...(answer as Result<'fetchLabelList'>).labels];
    for (const w of writes) {
      if (w.answered || w.source !== 'changeLabel') continue;
      const [kind, wid, label] = w.args;
      if (wid !== id) continue;
      if (w.reply) labels = [...w.reply.labels];
      else if (kind === 'remove') labels = labels.filter((l) => l !== label);
      else if (!labels.includes(label)) labels = [...labels, label];
    }
    return { labels } as never;
  }
  return undefined;
};
