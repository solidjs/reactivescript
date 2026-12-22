import * as api from './src/api.js';

// Every source answers in a record and never throws: a refusal travels in `error`,
// so the page can say what failed and roll back the change it made at once.

type Issue = { id: number; title: string; assignee: string | null };
type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// The open list keeps its last good answer, so the tab count can keep the last number shown.
let openMemory: { items: Issue[]; everOk: boolean } = { items: [], everOk: false };

export async function loadList(filter: string) {
  const f = filter === 'closed' ? 'closed' : 'open';
  try {
    const items = await api.fetchIssues(f);
    if (f === 'open') openMemory = { items, everOk: true };
    return { ok: true, error: '', everOk: openMemory.everOk, items };
  } catch (e) {
    const items = f === 'open' ? openMemory.items : [];
    return { ok: false, error: message(e), everOk: openMemory.everOk, items };
  }
}

export async function loadDetail(id: number) {
  try {
    const d = await api.fetchIssue(id);
    if (d === null) return { ok: true, error: '', found: false, id, title: '', body: '' };
    return { ok: true, error: '', found: true, id, title: d.title, body: d.body };
  } catch (e) {
    return { ok: false, error: message(e), found: false, id, title: '', body: '' };
  }
}

export async function loadComments(id: number) {
  try {
    const rows = await api.fetchComments(id);
    return { ok: true, error: '', rows };
  } catch (e) {
    return { ok: false, error: message(e), rows: [] as { author: string; text: string }[] };
  }
}

export async function loadLabels(id: number) {
  try {
    const labels = await api.fetchLabels(id);
    return { ok: true, error: '', labels };
  } catch (e) {
    return { ok: false, error: message(e), labels: [] as string[] };
  }
}

export async function findHits(q: string) {
  try {
    const hits = await api.search(q);
    return { ok: true, error: '', query: q, hits };
  } catch (e) {
    return { ok: false, error: message(e), query: q, hits: [] as { id: number; name: string }[] };
  }
}

export async function loadItem(id: number) {
  try {
    const it = await api.fetchItem(id);
    if (it === null) return { ok: true, error: '', found: false, id, name: '', blurb: '' };
    return { ok: true, error: '', found: true, id, name: it.name, blurb: it.blurb };
  } catch (e) {
    return { ok: false, error: message(e), found: false, id, name: '', blurb: '' };
  }
}

export async function loadCfg(seq: number, gen: number) {
  try {
    const s = await api.loadSettings();
    return { seq, gen, ok: true, error: '', name: s.name, theme: s.theme, density: s.density };
  } catch (e) {
    return { seq, gen, ok: false, error: message(e), name: '', theme: '', density: '' };
  }
}

export async function doSave(seq: number, gen: number, name: string, theme: string, density: string) {
  try {
    const s = await api.saveSettings({ name, theme: theme as Theme, density: density as Density });
    return { seq, gen, ok: true, error: '', name: s.name, theme: s.theme, density: s.density };
  } catch (e) {
    return { seq, gen, ok: false, error: message(e), name: '', theme: '', density: '' };
  }
}

// Writes answer with the request's own tags, so the page can match each reply to its change.
async function write(
  seq: number, gen: number, id: number, who: string, text: string, origin: string,
  run: () => Promise<unknown>,
) {
  try {
    await run();
    return { seq, gen, id, who, text, origin, ok: true, error: '' };
  } catch (e) {
    return { seq, gen, id, who, text, origin, ok: false, error: message(e) };
  }
}

export function doAssign(seq: number, gen: number, id: number, user: string, origin: string) {
  return write(seq, gen, id, user, user, origin, () => api.assign(id, user));
}

export function doRename(seq: number, gen: number, id: number, title: string) {
  return write(seq, gen, id, '', title, 'detail', () => api.renameIssue(id, title));
}

export function doClose(seq: number, gen: number, id: number, origin: string) {
  return write(seq, gen, id, '', '', origin, () => api.closeIssue(id));
}

export function doPost(seq: number, gen: number, id: number, who: string, text: string) {
  return write(seq, gen, id, who, text, 'detail', () => api.addComment(id, who, text));
}

export function doAddLabel(seq: number, gen: number, id: number, label: string) {
  return write(seq, gen, id, '', label, 'detail', () => api.addLabel(id, label));
}

export function doRemoveLabel(seq: number, gen: number, id: number, label: string) {
  return write(seq, gen, id, '', label, 'detail', () => api.removeLabel(id, label));
}
