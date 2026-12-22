import * as api from './src/api.js';

// Each source answers a reply record: its own failure travels in `error`, so the
// app shows the server's message and not the runtime's name for the source.

const msgOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export async function listIssues(filter: string): Promise<{ error: string; items: { id: number; title: string; assignee: string | null }[] }> {
  try {
    return { error: '', items: await api.fetchIssues(filter === 'closed' ? 'closed' : 'open') };
  } catch (e) {
    return { error: msgOf(e), items: [] };
  }
}

export async function issueOne(id: number): Promise<{ error: string; found: boolean; id: number; title: string; body: string }> {
  try {
    const d = await api.fetchIssue(id);
    return d === null
      ? { error: '', found: false, id, title: '', body: '' }
      : { error: '', found: true, id: d.id, title: d.title, body: d.body };
  } catch (e) {
    return { error: msgOf(e), found: false, id, title: '', body: '' };
  }
}

export async function issueComments(id: number): Promise<{ error: string; items: { author: string; text: string }[] }> {
  try {
    return { error: '', items: await api.fetchComments(id) };
  } catch (e) {
    return { error: msgOf(e), items: [] };
  }
}

export async function issueLabels(id: number): Promise<{ error: string; items: string[] }> {
  try {
    return { error: '', items: await api.fetchLabels(id) };
  } catch (e) {
    return { error: msgOf(e), items: [] };
  }
}

export async function helpSearch(q: string): Promise<{ error: string; items: { id: number; name: string }[] }> {
  try {
    return { error: '', items: await api.search(q) };
  } catch (e) {
    return { error: msgOf(e), items: [] };
  }
}

export async function helpItem(id: number): Promise<{ error: string; found: boolean; id: number; name: string; blurb: string }> {
  try {
    const it = await api.fetchItem(id);
    return it === null
      ? { error: '', found: false, id, name: '', blurb: '' }
      : { error: '', found: true, id: it.id, name: it.name, blurb: it.blurb };
  } catch (e) {
    return { error: msgOf(e), found: false, id, name: '', blurb: '' };
  }
}

export async function loadSettingsTS(): Promise<{ error: string; name: string; theme: string; density: string }> {
  try {
    const s = await api.loadSettings();
    return { error: '', name: s.name, theme: s.theme, density: s.density };
  } catch (e) {
    return { error: msgOf(e), name: '', theme: '', density: '' };
  }
}

export async function saveSettingsTS(name: string, theme: string, density: string): Promise<{ error: string; name: string; theme: string; density: string }> {
  try {
    const s = await api.saveSettings({
      name,
      theme: theme as 'light' | 'dark',
      density: density as 'comfortable' | 'compact',
    });
    return { error: '', name: s.name, theme: s.theme, density: s.density };
  } catch (e) {
    return { error: msgOf(e), name, theme, density };
  }
}

// Writes never throw: a declined write answers ok=false with the server's message,
// so the app can roll back the optimistic change it showed.
export async function doWrite(kind: string, id: number, a: string, b: string): Promise<{ ok: boolean; error: string }> {
  try {
    switch (kind) {
      case 'assign':
      case 'rowAssign':
        await api.assign(id, a);
        break;
      case 'rename':
        await api.renameIssue(id, a);
        break;
      case 'close':
      case 'rowClose':
        await api.closeIssue(id);
        break;
      case 'comment':
        await api.addComment(id, a, b);
        break;
      case 'addLabel':
        await api.addLabel(id, a);
        break;
      case 'removeLabel':
        await api.removeLabel(id, a);
        break;
      default:
        throw new Error(`unknown write ${kind}`);
    }
    return { ok: true, error: '' };
  } catch (e) {
    return { ok: false, error: msgOf(e) };
  }
}
