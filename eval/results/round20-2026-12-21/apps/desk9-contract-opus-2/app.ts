// The issue desk's data module: each source calls the backend (src/api.js) and answers
// exactly its declared shape. Reads that fail throw with the server's message as the
// error's `reason`, so the view can show it; writes answer a Reply, `ok: false` with the
// server's message when it declined. `overlay` shows each write before its reply.
import type { Answer, Overlay, Result, Sources, Write } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Issue = Result<'loadIssues'>[number];
type Comment = Result<'loadComments'>[number];
type Reply = Result<'assignIssue'>;
type Settings = Result<'loadPrefs'>;

const messageOf = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : 'something went wrong';

/** A read failed: rethrow with the server's message as the reason the view shows. */
const readFailed = (e: unknown): never => {
  const message = messageOf(e);
  throw Object.assign(new Error(message), { reason: message });
};

/** Run a write and answer a Reply: declined writes are replies too. */
const write = async (id: number, gen: number, run: () => Promise<unknown>): Promise<Reply> => {
  try {
    await run();
    return { ok: true, error: '', id, gen };
  } catch (e) {
    return { ok: false, error: messageOf(e), id, gen };
  }
};

const theme = (t: string): 'light' | 'dark' => (t === 'dark' ? 'dark' : 'light');
const density = (d: string): 'comfortable' | 'compact' => (d === 'compact' ? 'compact' : 'comfortable');

const sources: Sources = {
  loadIssues: async ([filter]): Promise<Result<'loadIssues'>> => {
    try {
      const rows = await api.fetchIssues(filter === 'closed' ? 'closed' : 'open');
      return rows.map((r): Issue => ({ id: r.id, title: r.title, assignee: r.assignee ?? '' }));
    } catch (e) {
      return readFailed(e);
    }
  },
  loadIssue: async ([id]): Promise<Result<'loadIssue'>> => {
    try {
      const d = await api.fetchIssue(id);
      if (d === null) return { found: false, id, title: '', body: '' };
      return { found: true, id: d.id, title: d.title, body: d.body };
    } catch (e) {
      return readFailed(e);
    }
  },
  loadComments: async ([id]): Promise<Result<'loadComments'>> => {
    try {
      const rows = await api.fetchComments(id);
      return rows.map((c): Comment => ({ author: c.author, text: c.text, sending: false }));
    } catch (e) {
      return readFailed(e);
    }
  },
  loadLabels: async ([id]): Promise<Result<'loadLabels'>> => {
    try {
      return [...(await api.fetchLabels(id))];
    } catch (e) {
      return readFailed(e);
    }
  },
  findHelp: async ([q]): Promise<Result<'findHelp'>> => {
    try {
      const hits = await api.search(q);
      return { q, hits: hits.map((h) => ({ id: h.id, name: h.name })) };
    } catch (e) {
      return readFailed(e);
    }
  },
  loadItem: async ([id]): Promise<Result<'loadItem'>> => {
    try {
      const it = await api.fetchItem(id);
      if (it === null) return { found: false, id, name: '', blurb: '' };
      return { found: true, id: it.id, name: it.name, blurb: it.blurb };
    } catch (e) {
      return readFailed(e);
    }
  },
  loadPrefs: async (): Promise<Result<'loadPrefs'>> => {
    try {
      const s = await api.loadSettings();
      return { name: s.name, theme: s.theme, density: s.density, saving: false };
    } catch (e) {
      return readFailed(e);
    }
  },

  assignIssue: ([id, user, gen]) => write(id, gen, () => api.assign(id, user)),
  renameIssue: ([id, title, gen]) => write(id, gen, () => api.renameIssue(id, title)),
  closeIssue: ([id, gen]) => write(id, gen, () => api.closeIssue(id)),
  rowAction: ([kind, id, user, epoch]) =>
    write(id, epoch, () => (kind === 'close' ? api.closeIssue(id) : api.assign(id, user))),
  addComment: ([id, author, text, gen]) => write(id, gen, () => api.addComment(id, author, text)),
  changeLabel: ([kind, id, label, gen]) =>
    write(id, gen, () => (kind === 'remove' ? api.removeLabel(id, label) : api.addLabel(id, label))),
  saveSettings: async ([name, t, d, epoch]): Promise<Result<'saveSettings'>> => {
    try {
      const s = await api.saveSettings({ name, theme: theme(t), density: density(d) });
      return { ok: true, error: '', gen: epoch, name: s.name, theme: s.theme, density: s.density };
    } catch (e) {
      return { ok: false, error: messageOf(e), gen: epoch, name, theme: t, density: d };
    }
  },
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// ---- Optimistic writes ----

/** A write still to show: not declined by the server, and not yet in the answer. */
const showing = (w: Write): boolean => {
  if (w.answered) return false;
  const reply = w.reply as Reply | undefined;
  return reply === undefined || reply.ok;
};

const overlayIssues = (filter: string, answer: Issue[], writes: readonly Write[]): Issue[] => {
  let rows = answer.map((r) => ({ ...r }));
  for (const w of writes) {
    if (!showing(w)) continue;
    if (w.source === 'assignIssue') {
      const [id, user] = w.args as [number, string, number];
      rows = rows.map((r) => (r.id === id ? { ...r, assignee: user } : r));
    } else if (w.source === 'renameIssue') {
      const [id, title] = w.args as [number, string, number];
      rows = rows.map((r) => (r.id === id ? { ...r, title } : r));
    } else if (w.source === 'closeIssue') {
      const [id] = w.args as [number, number];
      if (filter === 'open') rows = rows.filter((r) => r.id !== id);
    } else if (w.source === 'rowAction') {
      const [kind, id, user] = w.args as [string, number, string, number];
      if (kind === 'close') {
        if (filter === 'open') rows = rows.filter((r) => r.id !== id);
      } else {
        rows = rows.map((r) => (r.id === id ? { ...r, assignee: user } : r));
      }
    }
  }
  return rows;
};

export const overlay: Overlay = (source, args, answer, writes) => {
  switch (source) {
    case 'loadIssues': {
      const [filter] = args as [string];
      return overlayIssues(filter, answer as Issue[], writes) as never;
    }
    case 'loadIssue': {
      const shown = { ...(answer as Result<'loadIssue'>) };
      if (!shown.found) return undefined;
      for (const w of writes) {
        if (!showing(w) || w.source !== 'renameIssue') continue;
        const [id, title] = w.args as [number, string, number];
        if (id === shown.id) shown.title = title;
      }
      return shown as never;
    }
    case 'loadComments': {
      const [issue] = args as [number];
      const shown: Comment[] = (answer as Comment[]).map((c) => ({ ...c }));
      for (const w of writes) {
        if (!showing(w) || w.source !== 'addComment') continue;
        const [id, author, text] = w.args as [number, string, string, number];
        if (id !== issue) continue;
        shown.push({ author, text, sending: w.reply === undefined });
      }
      return shown as never;
    }
    case 'loadLabels': {
      const [issue] = args as [number];
      let shown = [...(answer as string[])];
      for (const w of writes) {
        if (!showing(w) || w.source !== 'changeLabel') continue;
        const [kind, id, label] = w.args as [string, number, string, number];
        if (id !== issue) continue;
        if (kind === 'remove') shown = shown.filter((l) => l !== label);
        else if (!shown.includes(label)) shown.push(label);
      }
      return shown as never;
    }
    case 'loadPrefs': {
      let shown: Settings = { ...(answer as Settings) };
      for (const w of writes) {
        if (!showing(w) || w.source !== 'saveSettings') continue;
        const reply = w.reply as Result<'saveSettings'> | undefined;
        const [name, t, d] = w.args as [string, string, string, number];
        shown = reply
          ? { name: reply.name, theme: reply.theme, density: reply.density, saving: false }
          : { name, theme: t, density: d, saving: true };
      }
      return shown as never;
    }
    default:
      return undefined;
  }
};
