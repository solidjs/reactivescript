import * as api from './src/api.js';
import type { Answer, Overlay, Sources } from './app.contract.d.ts';

export const grants = '';

// A write as the overlay sees it: `reply` is its shaped reply once landed.
type Write = { source: string; args: unknown[]; reply?: { ok: boolean }; answered: boolean; keep: () => void };

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const refused = (w: Write): boolean => w.reply !== undefined && w.reply.ok === false;
const ack = async (run: () => Promise<unknown>, gen: number) => {
  try {
    await run();
    return { ok: true, error: '', gen };
  } catch (e) {
    return { ok: false, error: why(e), gen };
  }
};

type Mode = 'open' | 'closed';
type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';

const sources: Sources = {
  listIssues: async ([mode]) => {
    try {
      const rows = await api.fetchIssues(mode as Mode);
      return { error: '', items: rows.map((r) => ({ id: r.id, title: r.title, assignee: r.assignee ?? '' })) };
    } catch (e) {
      return { error: why(e), items: [] };
    }
  },
  issueDetail: async ([id]) => {
    try {
      const d = await api.fetchIssue(id);
      if (d === null) return { error: '', found: false, id, title: '', body: '' };
      return { error: '', found: true, id: d.id, title: d.title, body: d.body };
    } catch (e) {
      return { error: why(e), found: false, id, title: '', body: '' };
    }
  },
  listComments: async ([id]) => {
    try {
      return { error: '', items: await api.fetchComments(id) };
    } catch (e) {
      return { error: why(e), items: [] };
    }
  },
  listLabels: async ([id]) => {
    try {
      return { error: '', items: await api.fetchLabels(id) };
    } catch (e) {
      return { error: why(e), items: [] };
    }
  },
  searchHelp: async ([q]) => {
    try {
      const hits = await api.search(q);
      return { error: '', items: hits.map((h) => ({ id: h.id, name: h.name })) };
    } catch (e) {
      return { error: why(e), items: [] };
    }
  },
  helpItem: async ([id]) => {
    try {
      const it = await api.fetchItem(id);
      if (it === null) return { error: '', found: false, id, name: '', blurb: '' };
      return { error: '', found: true, id: it.id, name: it.name, blurb: it.blurb };
    } catch (e) {
      return { error: why(e), found: false, id, name: '', blurb: '' };
    }
  },
  loadSettings: async () => {
    try {
      const s = await api.loadSettings();
      return { error: '', name: s.name, theme: s.theme, density: s.density };
    } catch (e) {
      return { error: why(e), name: '', theme: '', density: '' };
    }
  },
  assignIssue: ([id, user, gen]) => ack(() => api.assign(id, user), gen),
  renameIssue: ([id, title, gen]) => ack(() => api.renameIssue(id, title), gen),
  closeIssue: ([id, gen]) => ack(() => api.closeIssue(id), gen),
  postComment: ([id, author, text, gen]) => ack(() => api.addComment(id, author, text), gen),
  addLabel: ([id, label, gen]) => ack(() => api.addLabel(id, label), gen),
  removeLabel: ([id, label, gen]) => ack(() => api.removeLabel(id, label), gen),
  saveSettings: async ([name, theme, density, gen]) => {
    try {
      const s = await api.saveSettings({ name, theme: theme as Theme, density: density as Density });
      return { ok: true, error: '', gen, name: s.name, theme: s.theme, density: s.density };
    } catch (e) {
      return { ok: false, error: why(e), gen, name: '', theme: '', density: '' };
    }
  },
};

// Optimistic writes: each write shows until the answer asked after it lands includes it (then it
// stops) or keep() holds it. A refused write (reply ok: false) never shows.
export const overlay: Overlay = (source, args, answer, writes) => {
  const ws = writes as unknown as Write[];
  if (source === 'listIssues') {
    const mode = String(args[0]);
    const a = answer as { error: string; items: { id: number; title: string; assignee: string }[] };
    let items = a.items.map((i) => ({ ...i }));
    for (const w of ws) {
      if (refused(w)) continue;
      const [id, val] = w.args as [number, string];
      const row = items.find((i) => i.id === id);
      if (!row) continue;
      if (w.source === 'assignIssue') {
        if (row.assignee === val) continue;
        if (w.answered) w.keep();
        row.assignee = val;
      } else if (w.source === 'renameIssue') {
        if (row.title === val) continue;
        if (w.answered) w.keep();
        row.title = val;
      } else if (w.source === 'closeIssue' && mode === 'open') {
        if (w.answered) w.keep();
        items = items.filter((i) => i.id !== id);
      }
    }
    return { error: a.error, items } as never;
  }
  if (source === 'issueDetail') {
    const id = Number(args[0]);
    const a = answer as { error: string; found: boolean; id: number; title: string; body: string };
    let title = a.title;
    for (const w of ws) {
      if (refused(w) || w.source !== 'renameIssue') continue;
      const [wid, t] = w.args as [number, string];
      if (wid !== id || !a.found || t === title) continue;
      if (w.answered) w.keep();
      title = t;
    }
    return { ...a, title } as never;
  }
  if (source === 'listComments') {
    const id = Number(args[0]);
    const a = answer as { error: string; items: { author: string; text: string }[] };
    const items = a.items.map((r) => ({ ...r }));
    for (const w of ws) {
      if (refused(w) || w.source !== 'postComment') continue;
      const [wid, author, text] = w.args as [number, string, string];
      if (wid !== id) continue;
      if (items.some((r) => r.author === author && r.text === text)) continue;
      if (w.answered) w.keep();
      items.push({ author, text: w.reply === undefined ? `${text} (sending…)` : text });
    }
    return { error: a.error, items } as never;
  }
  if (source === 'listLabels') {
    const id = Number(args[0]);
    const a = answer as { error: string; items: string[] };
    let items = [...a.items];
    for (const w of ws) {
      if (refused(w) || (w.source !== 'addLabel' && w.source !== 'removeLabel')) continue;
      const [wid, label] = w.args as [number, string];
      if (wid !== id) continue;
      if (w.source === 'addLabel') {
        if (items.includes(label)) continue;
        if (w.answered) w.keep();
        items = [...items, label];
      } else {
        if (!items.includes(label)) continue;
        if (w.answered) w.keep();
        items = items.filter((l) => l !== label);
      }
    }
    return { error: a.error, items } as never;
  }
  return undefined;
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
