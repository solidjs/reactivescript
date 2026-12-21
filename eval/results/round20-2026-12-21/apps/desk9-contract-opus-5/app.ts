// The issue desk's data module: each source asks the backend (src/api.js) and answers exactly
// its shape. Rejections pass through, so the view reads them as failure(x).message. The overlay
// shows each write before its reply; a write that fails stops showing and the resource is asked again.
import * as api from './src/api.js';
import type { Answer, Overlay, Result, Sources, Write } from './app.contract.d.ts';

export const grants = '';

type Issue = Result<'loadIssues'>[number];
type Comment = Result<'loadComments'>[number];
type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';

const toTheme = (t: string): Theme => (t === 'dark' ? 'dark' : 'light');
const toDensity = (d: string): Density => (d === 'compact' ? 'compact' : 'comfortable');

const sources: Sources = {
  loadIssues: async ([filter]): Promise<Result<'loadIssues'>> => {
    const rows = await api.fetchIssues(filter === 'closed' ? 'closed' : 'open');
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      assignee: r.assignee ?? '',
      assigned: r.assignee !== null,
    }));
  },
  loadIssue: async ([id]): Promise<Result<'loadIssue'>> => {
    const d = await api.fetchIssue(id);
    if (d === null) return { found: false, id, title: '', serverTitle: '', body: '' };
    return { found: true, id: d.id, title: d.title, serverTitle: d.title, body: d.body };
  },
  assignIssue: async ([id, user]): Promise<Result<'assignIssue'>> => {
    const r = await api.assign(id, user);
    return { id: r.id };
  },
  renameIssue: async ([id, title]): Promise<Result<'renameIssue'>> => {
    const r = await api.renameIssue(id, title);
    return { id: r.id };
  },
  closeIssue: async ([id]): Promise<Result<'closeIssue'>> => {
    const r = await api.closeIssue(id);
    return { id: r.id };
  },
  loadComments: async ([id]): Promise<Result<'loadComments'>> => {
    const cs = await api.fetchComments(id);
    return cs.map((c) => ({ author: c.author, text: c.text, sending: false }));
  },
  postComment: async ([id, author, text]): Promise<Result<'postComment'>> => {
    await api.addComment(id, author, text);
    return { id };
  },
  loadLabels: async ([id]): Promise<Result<'loadLabels'>> => {
    const ls = await api.fetchLabels(id);
    return ls.map((l) => String(l));
  },
  addLabelTo: async ([id, label]): Promise<Result<'addLabelTo'>> => {
    await api.addLabel(id, label);
    return { id };
  },
  removeLabelFrom: async ([id, label]): Promise<Result<'removeLabelFrom'>> => {
    await api.removeLabel(id, label);
    return { id };
  },
  searchRelated: async ([q]): Promise<Result<'searchRelated'>> => {
    const hits = await api.search(q);
    return hits.map((h) => ({ id: h.id, name: h.name }));
  },
  searchHelp: async ([q, gen]): Promise<Result<'searchHelp'>> => {
    const hits = await api.search(q);
    return { q, gen, hits: hits.map((h) => ({ id: h.id, name: h.name })) };
  },
  loadItem: async ([id]): Promise<Result<'loadItem'>> => {
    const it = await api.fetchItem(id);
    if (it === null) return { found: false, id, name: '', blurb: '' };
    return { found: true, id: it.id, name: it.name, blurb: it.blurb };
  },
  loadSettings: async (): Promise<Result<'loadSettings'>> => {
    const s = await api.loadSettings();
    return { name: s.name, theme: s.theme, density: s.density };
  },
  saveSettings: async ([name, theme, density]): Promise<Result<'saveSettings'>> => {
    const s = await api.saveSettings({ name, theme: toTheme(theme), density: toDensity(density) });
    return { name: s.name, theme: s.theme, density: s.density };
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// Writes the answer already includes (asked after their reply) are not applied again.
const live = (writes: readonly Write[]) => writes.filter((w) => !w.answered);

function overlayIssues(filter: string, answer: Issue[], writes: readonly Write[]): Issue[] {
  let shown = answer.map((i) => ({ ...i }));
  for (const w of live(writes)) {
    if (w.source === 'assignIssue') {
      const [id, user] = w.args;
      shown = shown.map((i) => (i.id === id ? { ...i, assignee: user, assigned: true } : i));
    } else if (w.source === 'renameIssue') {
      const [id, title] = w.args;
      shown = shown.map((i) => (i.id === id ? { ...i, title } : i));
    } else if (w.source === 'closeIssue' && filter === 'open') {
      const [id] = w.args;
      shown = shown.filter((i) => i.id !== id);
    }
  }
  return shown;
}

function overlayComments(id: number, answer: Comment[], writes: readonly Write[]): Comment[] {
  const shown = answer.map((c) => ({ ...c }));
  for (const w of live(writes)) {
    if (w.source !== 'postComment') continue;
    const [issue, author, text] = w.args;
    if (issue !== id) continue;
    shown.push({ author, text, sending: w.reply === undefined });
  }
  return shown;
}

function overlayLabels(id: number, answer: string[], writes: readonly Write[]): string[] {
  let shown = [...answer];
  for (const w of live(writes)) {
    if (w.source === 'addLabelTo') {
      const [issue, label] = w.args;
      if (issue === id && !shown.includes(label)) shown = [...shown, label];
    } else if (w.source === 'removeLabelFrom') {
      const [issue, label] = w.args;
      if (issue === id) shown = shown.filter((l) => l !== label);
    }
  }
  return shown;
}

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'loadIssues') {
    const [filter] = args as [string, number, number];
    return overlayIssues(filter, answer as Issue[], writes) as never;
  }
  if (source === 'loadIssue') {
    const [id] = args as [number, number, number, number];
    const detail = answer as Result<'loadIssue'>;
    if (!detail.found) return undefined;
    let title = detail.title;
    for (const w of live(writes)) {
      if (w.source === 'renameIssue' && w.args[0] === id) title = w.args[1];
    }
    return { ...detail, title } as never;
  }
  if (source === 'loadComments') {
    const [id] = args as [number, number, number];
    return overlayComments(id, answer as Comment[], writes) as never;
  }
  if (source === 'loadLabels') {
    const [id] = args as [number, number, number];
    return overlayLabels(id, answer as string[], writes) as never;
  }
  return undefined;
};
