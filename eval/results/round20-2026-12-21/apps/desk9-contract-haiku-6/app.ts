import * as api from './src/api.js';
import type { Answer, Sources } from './app.contract.d.ts';

export const grants = '';

// A refusal or a failed request is a reply, never a throw: the view shows its message.
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

type Mode = 'open' | 'closed';
type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';

const sources: Sources = {
  listIssues: async ([mode]) => {
    try {
      const rows = await api.fetchIssues(mode as Mode);
      return { status: 'ok', error: '', items: rows.map((r) => ({ id: r.id, title: r.title, assignee: r.assignee ?? '' })) };
    } catch (e) {
      return { status: 'error', error: message(e), items: [] };
    }
  },
  getIssue: async ([id]) => {
    try {
      const issue = await api.fetchIssue(id);
      if (issue === null) return { status: 'missing', error: '', title: '', body: '' };
      return { status: 'ok', error: '', title: issue.title, body: issue.body };
    } catch (e) {
      return { status: 'error', error: message(e), title: '', body: '' };
    }
  },
  listComments: async ([id]) => {
    try {
      const rows = await api.fetchComments(id);
      return { status: 'ok', error: '', items: rows.map((c) => ({ author: c.author, msg: c.text })) };
    } catch (e) {
      return { status: 'error', error: message(e), items: [] };
    }
  },
  listLabels: async ([id]) => {
    try {
      return { status: 'ok', error: '', items: await api.fetchLabels(id) };
    } catch (e) {
      return { status: 'error', error: message(e), items: [] };
    }
  },
  searchHelp: async ([q]) => {
    try {
      const hits = await api.search(q);
      return { status: 'ok', error: '', q, items: hits.map((h) => ({ id: h.id, name: h.name })) };
    } catch (e) {
      return { status: 'error', error: message(e), q, items: [] };
    }
  },
  getItem: async ([id]) => {
    try {
      const item = await api.fetchItem(id);
      if (item === null) return { status: 'missing', error: '', name: '', blurb: '' };
      return { status: 'ok', error: '', name: item.name, blurb: item.blurb };
    } catch (e) {
      return { status: 'error', error: message(e), name: '', blurb: '' };
    }
  },
  loadSettings: async () => {
    try {
      const s = await api.loadSettings();
      return { status: 'ok', error: '', name: s.name, theme: s.theme, density: s.density };
    } catch (e) {
      return { status: 'error', error: message(e), name: '', theme: '', density: '' };
    }
  },
  saveSettings: async ([name, theme, density]) => {
    try {
      const s = await api.saveSettings({ name, theme: theme as Theme, density: density as Density });
      return { ok: true, error: '', name: s.name, theme: s.theme, density: s.density };
    } catch (e) {
      return { ok: false, error: message(e), name: '', theme: '', density: '' };
    }
  },
  assignIssue: async ([seq, id, user]) => {
    try {
      await api.assign(id, user);
      return { ok: true, error: '', seq };
    } catch (e) {
      return { ok: false, error: message(e), seq };
    }
  },
  renameIssue: async ([seq, id, title]) => {
    try {
      await api.renameIssue(id, title);
      return { ok: true, error: '', seq };
    } catch (e) {
      return { ok: false, error: message(e), seq };
    }
  },
  closeIssue: async ([seq, id]) => {
    try {
      await api.closeIssue(id);
      return { ok: true, error: '', seq };
    } catch (e) {
      return { ok: false, error: message(e), seq };
    }
  },
  addCommentTo: async ([seq, id, author, text]) => {
    try {
      await api.addComment(id, author, text);
      return { ok: true, error: '', seq };
    } catch (e) {
      return { ok: false, error: message(e), seq };
    }
  },
  changeLabel: async ([seq, id, adding, label]) => {
    try {
      if (adding) await api.addLabel(id, label);
      else await api.removeLabel(id, label);
      return { ok: true, error: '', seq };
    } catch (e) {
      return { ok: false, error: message(e), seq };
    }
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
