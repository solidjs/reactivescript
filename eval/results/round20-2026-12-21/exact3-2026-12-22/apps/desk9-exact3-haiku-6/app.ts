import * as api from './src/api.js';

// The sources Contract calls by name. Each one wraps one call to the backend
// and answers the shape that app.contract declares for it. Optimistic state
// and its rollback live in app.contract; `doOp` reports each write's outcome
// as a value, so the view can take back what the server declined.

export async function listIssues(filter: string) {
  const rows = await api.fetchIssues(filter === 'closed' ? 'closed' : 'open');
  return { loaded: true, rows };
}

export async function loadDetail(id: number) {
  const d = await api.fetchIssue(id);
  return d === null
    ? { found: false, title: '', body: '' }
    : { found: true, title: d.title, body: d.body };
}

export async function loadComments(id: number) {
  const comments = await api.fetchComments(id);
  return comments.map((c, i) => ({ id: i, author: c.author, text: c.text }));
}

export function loadLabels(id: number) {
  return api.fetchLabels(id);
}

export function searchHelp(q: string) {
  return api.search(q);
}

export async function loadItem(id: number) {
  const item = await api.fetchItem(id);
  return item === null
    ? { found: false, name: '', blurb: '' }
    : { found: true, name: item.name, blurb: item.blurb };
}

export function loadSettings() {
  return api.loadSettings();
}

export function saveDraft(name: string, theme: string, density: string) {
  return api.saveSettings({
    name,
    theme: theme === 'dark' ? 'dark' : 'light',
    density: density === 'compact' ? 'compact' : 'comfortable',
  });
}

export type Reply = {
  token: number;
  ok: boolean;
  kind: string;
  id: number;
  scope: string;
  message: string;
};

export async function doOp(
  token: number,
  kind: string,
  id: number,
  value: string,
  author: string,
  scope: string,
): Promise<Reply> {
  try {
    if (kind === 'assign') await api.assign(id, value);
    else if (kind === 'rename') await api.renameIssue(id, value);
    else if (kind === 'close') await api.closeIssue(id);
    else if (kind === 'comment') await api.addComment(id, author, value);
    else if (kind === 'label') await api.addLabel(id, value);
    else if (kind === 'unlabel') await api.removeLabel(id, value);
    return { token, ok: true, kind, id, scope, message: '' };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { token, ok: false, kind, id, scope, message };
  }
}
