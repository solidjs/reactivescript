import * as api from './src/api.js';

// Every source below answers with a record and never rejects: a failed request
// comes back as `ok: false` with the server's message, so Contract shows it in
// place instead of through a failure state.

type Issue = { id: number; title: string; assignee: string | null };
type Hit = { id: number; name: string };
type Comment = { author: string; body: string };

type IssuesRes = { ok: boolean; error: string; listed: string; items: Issue[] };
type DetailRes = { ok: boolean; error: string; id: number; found: boolean; title: string; body: string };
type HitsRes = { ok: boolean; error: string; rid: number; hits: Hit[] };
type CommentsRes = { ok: boolean; error: string; rid: number; items: Comment[] };
type LabelsRes = { ok: boolean; error: string; rid: number; items: string[] };
type WriteRes = { seq: number; ok: boolean; error: string };
type ItemRes = { ok: boolean; error: string; id: number; found: boolean; name: string; blurb: string };
type Prefs = { ok: boolean; error: string; name: string; theme: string; density: string };

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export async function listIssues(filter: string): Promise<IssuesRes> {
  const listed = filter === 'closed' ? 'closed' : 'open';
  try {
    const items = await api.fetchIssues(listed);
    return {
      ok: true,
      error: '',
      listed,
      items: items.map(i => ({ id: i.id, title: i.title, assignee: i.assignee })),
    };
  } catch (e) {
    return { ok: false, error: messageOf(e), listed, items: [] };
  }
}

export async function issueDetail(id: number): Promise<DetailRes> {
  try {
    const d = await api.fetchIssue(id);
    if (d === null) return { ok: true, error: '', id, found: false, title: '', body: '' };
    return { ok: true, error: '', id, found: true, title: d.title, body: d.body };
  } catch (e) {
    return { ok: false, error: messageOf(e), id, found: false, title: '', body: '' };
  }
}

export async function issueComments(id: number): Promise<CommentsRes> {
  try {
    const list = await api.fetchComments(id);
    return { ok: true, error: '', rid: id, items: list.map(c => ({ author: c.author, body: c.text })) };
  } catch (e) {
    return { ok: false, error: messageOf(e), rid: id, items: [] };
  }
}

export async function issueLabels(id: number): Promise<LabelsRes> {
  try {
    const labels = await api.fetchLabels(id);
    return { ok: true, error: '', rid: id, items: labels };
  } catch (e) {
    return { ok: false, error: messageOf(e), rid: id, items: [] };
  }
}

// One write at a time, in the order the page sent them. `kind` picks the call;
// `arg` is the new assignee, title, comment text, label, or the label to remove.
export async function runWrite(seq: number, kind: string, id: number, who: string, arg: string): Promise<WriteRes> {
  try {
    switch (kind) {
      case 'assign': await api.assign(id, arg); break;
      case 'rename': await api.renameIssue(id, arg); break;
      case 'close': await api.closeIssue(id); break;
      case 'comment': await api.addComment(id, who, arg); break;
      case 'addLabel': await api.addLabel(id, arg); break;
      case 'removeLabel': await api.removeLabel(id, arg); break;
      default: throw new Error(`unknown change ${kind}`);
    }
    return { seq, ok: true, error: '' };
  } catch (e) {
    return { seq, ok: false, error: messageOf(e) };
  }
}

// The hits for `q`. `rid` echoes the key the caller asked under (an issue id for
// related help, 0 for the help page) so a stale answer can be told apart.
export async function searchHelp(rid: number, q: string): Promise<HitsRes> {
  try {
    const hits = await api.search(q);
    return { ok: true, error: '', rid, hits: hits.map(h => ({ id: h.id, name: h.name })) };
  } catch (e) {
    return { ok: false, error: messageOf(e), rid, hits: [] };
  }
}

export async function helpItem(id: number): Promise<ItemRes> {
  try {
    const it = await api.fetchItem(id);
    if (it === null) return { ok: true, error: '', id, found: false, name: '', blurb: '' };
    return { ok: true, error: '', id, found: true, name: it.name, blurb: it.blurb };
  } catch (e) {
    return { ok: false, error: messageOf(e), id, found: false, name: '', blurb: '' };
  }
}

export async function settingsLoad(): Promise<Prefs> {
  try {
    const s = await api.loadSettings();
    return { ok: true, error: '', name: s.name, theme: s.theme, density: s.density };
  } catch (e) {
    return { ok: false, error: messageOf(e), name: '', theme: '', density: '' };
  }
}

export async function settingsSave(name: string, theme: string, density: string): Promise<Prefs> {
  try {
    const s = await api.saveSettings({
      name,
      theme: theme === 'dark' ? 'dark' : 'light',
      density: density === 'compact' ? 'compact' : 'comfortable',
    });
    return { ok: true, error: '', name: s.name, theme: s.theme, density: s.density };
  } catch (e) {
    return { ok: false, error: messageOf(e), name: '', theme: '', density: '' };
  }
}
