import type { Answer, Overlay, Result, Sources } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type IssueList = Result<'loadIssues'>;
type CommentList = Result<'loadComments'>;
type LabelList = Result<'loadLabels'>;
type IssueDetail = Result<'loadIssue'>;
type Settings = Result<'loadSettings'>;
type Reply = Result<'assignIssue'>;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// A write the server declines answers a refusal, which the view shows.
async function write(run: () => Promise<unknown>): Promise<Reply> {
  try {
    await run();
    return { ok: true, error: '' };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}

const sources: Sources = {
  loadIssues: async ([filter]): Promise<IssueList> => {
    try {
      const rows = await api.fetchIssues(filter === 'closed' ? 'closed' : 'open');
      return {
        error: '',
        issues: rows.map((i) => ({ id: i.id, title: i.title, assignee: i.assignee ?? '', assigned: i.assignee !== null })),
      };
    } catch (e) {
      return { error: message(e), issues: [] };
    }
  },
  loadIssue: async ([id]): Promise<IssueDetail> => {
    try {
      const d = await api.fetchIssue(id);
      if (d === null) return { error: '', found: false, id, title: '', body: '' };
      return { error: '', found: true, id: d.id, title: d.title, body: d.body };
    } catch (e) {
      return { error: message(e), found: false, id, title: '', body: '' };
    }
  },
  loadComments: async ([id]): Promise<CommentList> => {
    try {
      const cs = await api.fetchComments(id);
      return { error: '', comments: cs.map((c) => ({ author: c.author, text: c.text, sending: false })) };
    } catch (e) {
      return { error: message(e), comments: [] };
    }
  },
  loadLabels: async ([id]): Promise<LabelList> => {
    try {
      return { error: '', labels: [...(await api.fetchLabels(id))] };
    } catch (e) {
      return { error: message(e), labels: [] };
    }
  },
  searchHelp: async ([q]): Promise<Result<'searchHelp'>> => {
    try {
      const hits = await api.search(q);
      return { error: '', q, hits: hits.map((h) => ({ id: h.id, name: h.name })) };
    } catch (e) {
      return { error: message(e), q, hits: [] };
    }
  },
  loadItem: async ([id]): Promise<Result<'loadItem'>> => {
    try {
      const it = await api.fetchItem(id);
      if (it === null) return { error: '', found: false, id, name: '', blurb: '' };
      return { error: '', found: true, id: it.id, name: it.name, blurb: it.blurb };
    } catch (e) {
      return { error: message(e), found: false, id, name: '', blurb: '' };
    }
  },
  loadSettings: async (): Promise<Settings> => {
    try {
      const s = await api.loadSettings();
      return { error: '', name: s.name, theme: s.theme, density: s.density };
    } catch (e) {
      return { error: message(e), name: '', theme: 'light', density: 'comfortable' };
    }
  },
  assignIssue: ([id, user]) => write(() => api.assign(id, user)),
  renameIssue: ([id, title]) => write(() => api.renameIssue(id, title)),
  closeIssue: ([id]) => write(() => api.closeIssue(id)),
  addComment: ([id, author, text]) => write(() => api.addComment(id, author, text)),
  addLabel: ([id, label]) => write(() => api.addLabel(id, label)),
  removeLabel: ([id, label]) => write(() => api.removeLabel(id, label)),
  saveSettings: ([name, theme, density]) =>
    write(() => api.saveSettings({
      name,
      theme: theme === 'dark' ? 'dark' : 'light',
      density: density === 'compact' ? 'compact' : 'comfortable',
    })),
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

type Write = Parameters<Overlay>[3][number];

// A write shows from its send until an answer asked after its reply, which already has it;
// one the server declined shows no more.
const declined = (w: Write): boolean => {
  const r = w.reply as Reply | undefined | null;
  return r !== undefined && r !== null && !r.ok;
};

export const overlay: Overlay = (source, args, answer, writes) => {
  const live = writes.filter((w) => !declined(w) && !w.answered);
  if (source === 'loadIssues') {
    const shown = answer as IssueList;
    if (shown.error !== '') return undefined;
    const [filter] = args as [string];
    let issues = shown.issues.map((i) => ({ ...i }));
    for (const w of live) {
      if (w.source === 'assignIssue') {
        const [id, user] = w.args as [number, string];
        issues = issues.map((i) => (i.id === id ? { ...i, assignee: user, assigned: true } : i));
      } else if (w.source === 'renameIssue') {
        const [id, title] = w.args as [number, string];
        issues = issues.map((i) => (i.id === id ? { ...i, title } : i));
      } else if (w.source === 'closeIssue' && filter === 'open') {
        const [id] = w.args as [number];
        issues = issues.filter((i) => i.id !== id);
      }
    }
    return { error: '', issues } as never;
  }
  if (source === 'loadIssue') {
    const shown = answer as IssueDetail;
    if (shown.error !== '' || !shown.found) return undefined;
    let title = shown.title;
    for (const w of live) {
      if (w.source !== 'renameIssue') continue;
      const [id, t] = w.args as [number, string];
      if (id === shown.id) title = t;
    }
    return { ...shown, title } as never;
  }
  if (source === 'loadComments') {
    const shown = answer as CommentList;
    if (shown.error !== '') return undefined;
    const [issueId] = args as [number];
    const comments = shown.comments.map((c) => ({ ...c }));
    for (const w of live) {
      if (w.source !== 'addComment') continue;
      const [id, author, text] = w.args as [number, string, string];
      if (id !== issueId) continue;
      comments.push({ author, text, sending: w.reply === undefined || w.reply === null });
    }
    return { error: '', comments } as never;
  }
  if (source === 'loadLabels') {
    const shown = answer as LabelList;
    if (shown.error !== '') return undefined;
    const [issueId] = args as [number];
    let labels = [...shown.labels];
    for (const w of live) {
      const [id, label] = w.args as [number, string];
      if (id !== issueId) continue;
      if (w.source === 'addLabel' && !labels.includes(label)) labels = [...labels, label];
      else if (w.source === 'removeLabel') labels = labels.filter((l) => l !== label);
    }
    return { error: '', labels } as never;
  }
  if (source === 'loadSettings') {
    const shown = answer as Settings;
    if (shown.error !== '') return undefined;
    let s = { ...shown };
    for (const w of live) {
      if (w.source !== 'saveSettings') continue;
      const [name, theme, density] = w.args as [string, string, string];
      s = { error: '', name, theme, density };
    }
    return s as never;
  }
  return undefined;
};
