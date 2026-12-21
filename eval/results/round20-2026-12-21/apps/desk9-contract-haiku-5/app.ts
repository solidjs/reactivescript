import type { Answer, Overlay, Sources } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

// Shapes of the view's answers (app.contract), as the overlay reads them.
type Issue = { id: number; title: string; assignee: string; unassigned: boolean };
type Detail = { found: boolean; id: number; title: string; body: string };
type Comment = { author: string; text: string; sending: boolean };
type Reply = { ok: boolean; error: string; id: number };
// A write as the runner hands it to the overlay: its reply once landed, and whether an answer asked after it has landed.
type Write = { source: string; args: unknown[]; reply?: { ok: boolean }; answered: boolean; keep: () => void };

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const refused = (w: Write): boolean => w.reply !== undefined && w.reply !== null && w.reply.ok === false;
const done = (id: number): Reply => ({ ok: true, error: '', id });
const declined = (id: number, e: unknown): Reply => ({ ok: false, error: message(e), id });

const sources: Sources = {
  fetchIssues: async ([filter]) =>
    (await api.fetchIssues(filter as 'open' | 'closed')).map((i) => ({
      id: i.id,
      title: i.title,
      assignee: i.assignee ?? '',
      unassigned: i.assignee === null,
    })),
  fetchIssue: async ([id]) => {
    const r = await api.fetchIssue(id);
    return r
      ? { found: true, id: r.id, title: r.title, body: r.body }
      : { found: false, id, title: '', body: '' };
  },
  fetchComments: async ([id]) =>
    (await api.fetchComments(id)).map((c) => ({ author: c.author, text: c.text, sending: false })),
  fetchLabels: async ([id]) => api.fetchLabels(id),
  search: async ([q]) => (await api.search(q)).map((h) => ({ id: h.id, name: h.name })),
  fetchItem: async ([id]) => {
    const r = await api.fetchItem(id);
    return r
      ? { found: true, id: r.id, name: r.name, blurb: r.blurb }
      : { found: false, id, name: '', blurb: '' };
  },
  loadSettings: async () => {
    const s = await api.loadSettings();
    return { name: s.name, theme: s.theme, density: s.density };
  },
  saveSettings: async ([name, theme, density]) => {
    try {
      const s = await api.saveSettings({
        name,
        theme: theme as 'light' | 'dark',
        density: density as 'comfortable' | 'compact',
      });
      return { ok: true, error: '', name: s.name, theme: s.theme, density: s.density };
    } catch (e) {
      return { ok: false, error: message(e), name: '', theme: '', density: '' };
    }
  },
  assignIssue: async ([id, user]) => {
    try {
      await api.assign(id, user);
      return done(id);
    } catch (e) {
      return declined(id, e);
    }
  },
  renameIssue: async ([id, title]) => {
    try {
      await api.renameIssue(id, title);
      return done(id);
    } catch (e) {
      return declined(id, e);
    }
  },
  closeIssue: async ([id]) => {
    try {
      await api.closeIssue(id);
      return done(id);
    } catch (e) {
      return declined(id, e);
    }
  },
  addComment: async ([id, author, text]) => {
    try {
      await api.addComment(id, author, text);
      return done(id);
    } catch (e) {
      return declined(id, e);
    }
  },
  addLabel: async ([id, label]) => {
    try {
      await api.addLabel(id, label);
      return done(id);
    } catch (e) {
      return declined(id, e);
    }
  },
  removeLabel: async ([id, label]) => {
    try {
      await api.removeLabel(id, label);
      return done(id);
    } catch (e) {
      return declined(id, e);
    }
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// Shows each write from the moment it is sent, until the server's answer has it. A refused write shows nothing:
// the answer comes back as it was. A write the answer does not yet reflect is kept.
export const overlay: Overlay = (source, args, answer, writes) => {
  const ws = writes as unknown as Write[];
  const argv = args as unknown as unknown[];

  if (source === 'fetchIssues') {
    const filter = argv[0] as string;
    const base = answer as unknown as Issue[];
    let out = base.map((i) => ({ ...i }));
    for (const w of ws) {
      if (refused(w)) continue;
      const id = w.args[0] as number;
      const cur = base.find((i) => i.id === id);
      if (w.source === 'assignIssue') {
        const user = w.args[1] as string;
        out = out.map((i) => (i.id === id ? { ...i, assignee: user, unassigned: false } : i));
        if (cur && (cur.assignee !== user || cur.unassigned) && w.answered) w.keep();
      } else if (w.source === 'renameIssue') {
        const title = w.args[1] as string;
        out = out.map((i) => (i.id === id ? { ...i, title } : i));
        if (cur && cur.title !== title && w.answered) w.keep();
      } else if (w.source === 'closeIssue' && filter === 'open') {
        out = out.filter((i) => i.id !== id);
        if (cur && w.answered) w.keep();
      }
    }
    return out as never;
  }

  if (source === 'fetchIssue') {
    const base = answer as unknown as Detail;
    if (!base.found) return undefined;
    let out = { ...base };
    for (const w of ws) {
      if (refused(w) || w.source !== 'renameIssue' || w.args[0] !== argv[0]) continue;
      const title = w.args[1] as string;
      out = { ...out, title };
      if (base.title !== title && w.answered) w.keep();
    }
    return out as never;
  }

  if (source === 'fetchComments') {
    const base = answer as unknown as Comment[];
    const out = base.map((c) => ({ ...c }));
    for (const w of ws) {
      if (refused(w) || w.source !== 'addComment' || w.args[0] !== argv[0]) continue;
      const author = w.args[1] as string;
      const text = w.args[2] as string;
      const has = base.some((c) => c.author === author && c.text === text);
      if (!has) out.push({ author, text, sending: w.reply === undefined });
      if (!has && w.answered) w.keep();
    }
    return out as never;
  }

  if (source === 'fetchLabels') {
    const base = answer as unknown as string[];
    let out = [...base];
    for (const w of ws) {
      if (refused(w) || w.args[0] !== argv[0]) continue;
      const label = w.args[1] as string;
      if (w.source === 'addLabel') {
        if (!out.includes(label)) out.push(label);
        if (!base.includes(label) && w.answered) w.keep();
      } else if (w.source === 'removeLabel') {
        out = out.filter((l) => l !== label);
        if (base.includes(label) && w.answered) w.keep();
      }
    }
    return out as never;
  }

  return undefined;
};
