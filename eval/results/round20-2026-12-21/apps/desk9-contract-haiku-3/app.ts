import * as api from './src/api.js';
import type { Answer, Sources } from './app.contract.d.ts';

export const grants = '';

// A refusal from the server is a reply with its message, not a thrown error.
const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const sources: Sources = {
  srcIssues: async ([filter]) => {
    try {
      const rows = await api.fetchIssues(filter as 'open' | 'closed');
      return { items: rows.map((i) => ({ id: i.id, title: i.title, assignee: i.assignee ?? '' })), error: '' };
    } catch (e) {
      return { items: [], error: msg(e) };
    }
  },
  srcDetail: async ([id]) => {
    try {
      const d = await api.fetchIssue(id);
      return d
        ? { found: true, id: d.id, title: d.title, body: d.body, error: '' }
        : { found: false, id, title: '', body: '', error: '' };
    } catch (e) {
      return { found: false, id, title: '', body: '', error: msg(e) };
    }
  },
  srcComments: async ([id]) => {
    try {
      const rows = await api.fetchComments(id);
      return { items: rows.map((c) => ({ author: c.author, text: c.text })), error: '' };
    } catch (e) {
      return { items: [], error: msg(e) };
    }
  },
  srcLabels: async ([id]) => {
    try {
      return { items: await api.fetchLabels(id), error: '' };
    } catch (e) {
      return { items: [], error: msg(e) };
    }
  },
  srcSearch: async ([q]) => {
    try {
      const hits = await api.search(q);
      return { hits: hits.map((h) => ({ id: h.id, name: h.name })), error: '' };
    } catch (e) {
      return { hits: [], error: msg(e) };
    }
  },
  srcItem: async ([id]) => {
    try {
      const item = await api.fetchItem(id);
      return item
        ? { found: true, name: item.name, blurb: item.blurb, error: '' }
        : { found: false, name: '', blurb: '', error: '' };
    } catch (e) {
      return { found: false, name: '', blurb: '', error: msg(e) };
    }
  },
  srcSettings: async () => {
    try {
      const s = await api.loadSettings();
      return { name: s.name, theme: s.theme, density: s.density, error: '' };
    } catch (e) {
      return { name: '', theme: '', density: '', error: msg(e) };
    }
  },
  srcSaveSettings: async ([name, theme, density]) => {
    try {
      const s = await api.saveSettings({
        name,
        theme: theme as 'light' | 'dark',
        density: density as 'comfortable' | 'compact',
      });
      return { ok: true, error: '', name: s.name, theme: s.theme, density: s.density };
    } catch (e) {
      return { ok: false, error: msg(e), name, theme, density };
    }
  },
  srcAssign: async ([id, value]) => {
    try {
      await api.assign(id, value);
      return { id, value, ok: true, error: '' };
    } catch (e) {
      return { id, value, ok: false, error: msg(e) };
    }
  },
  srcRename: async ([id, title]) => {
    try {
      await api.renameIssue(id, title);
      return { id, value: title, ok: true, error: '' };
    } catch (e) {
      return { id, value: title, ok: false, error: msg(e) };
    }
  },
  srcClose: async ([id]) => {
    try {
      await api.closeIssue(id);
      return { id, value: '', ok: true, error: '' };
    } catch (e) {
      return { id, value: '', ok: false, error: msg(e) };
    }
  },
  srcPost: async ([id, author, body]) => {
    try {
      await api.addComment(id, author, body);
      return { id, value: body, ok: true, error: '' };
    } catch (e) {
      return { id, value: body, ok: false, error: msg(e) };
    }
  },
  srcAddLabel: async ([id, label]) => {
    try {
      await api.addLabel(id, label);
      return { id, label, ok: true, error: '' };
    } catch (e) {
      return { id, label, ok: false, error: msg(e) };
    }
  },
  srcRemoveLabel: async ([id, label]) => {
    try {
      await api.removeLabel(id, label);
      return { id, label, ok: true, error: '' };
    } catch (e) {
      return { id, label, ok: false, error: msg(e) };
    }
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
