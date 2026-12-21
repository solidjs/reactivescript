import type { Answer, Sources } from './app.contract.d.ts';
import * as api from './src/api.js';

// The data module reaches only the backend's API, through src/api.js; it needs no storage.
export const grants = '';

type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';

// A refusal from the backend is thrown: the view reads it as a request failure and its message.
const sources: Sources = {
  loadOpen: async () => ({ loaded: true, items: await api.fetchIssues('open') }),
  loadClosed: () => api.fetchIssues('closed'),
  loadDetail: async ([id]) => {
    const d = await api.fetchIssue(id);
    return d
      ? { found: true, id: d.id, title: d.title, body: d.body }
      : { found: false, id, title: '', body: '' };
  },
  loadComments: ([id]) => api.fetchComments(id),
  loadLabels: ([id]) => api.fetchLabels(id),
  findHelp: ([title]) => api.search(title),
  searchHelp: ([q]) => api.search(q),
  loadItem: async ([id]) => {
    const it = await api.fetchItem(id);
    return it
      ? { found: true, id: it.id, name: it.name, blurb: it.blurb }
      : { found: false, id, name: '', blurb: '' };
  },
  loadPrefs: async () => {
    const s = await api.loadSettings();
    return { ok: true, name: s.name, theme: s.theme, density: s.density };
  },
  writeIssue: async ([kind, id, value]) => {
    if (kind === 'assign') await api.assign(id, value);
    else if (kind === 'rename') await api.renameIssue(id, value);
    else await api.closeIssue(id);
    return { ok: true };
  },
  writeLabel: async ([kind, id, label]) => {
    if (kind === 'add') await api.addLabel(id, label);
    else await api.removeLabel(id, label);
    return { ok: true };
  },
  writeComment: async ([id, author, text]) => {
    await api.addComment(id, author, text);
    return { ok: true };
  },
  writePrefs: async ([name, theme, density]) => {
    await api.saveSettings({ name, theme: theme as Theme, density: density as Density });
    return { ok: true };
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
