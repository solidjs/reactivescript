// Issue desk: the data module. Each source asks the backend (src/api.js) and answers
// exactly its shape. A failed read throws, so its resource keeps what it showed and says
// why; a declined write answers a Reply with ok: false and the server's message, tagged
// with the sequence number its action sent, so the view shows only the newest refusal.
// `overlay` shows each write before its reply and drops it when the server declines.
import type { Answer, Args, Overlay, Result, Sources, Write } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Issue = Result<'loadIssues'>['items'][number];
type Comment = Result<'loadComments'>[number];
type Reply = Result<'assignIssue'>;

const messageOf = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : 'something went wrong';

/** A read failed: rethrow it as an Error carrying the backend's message. */
const fail = (e: unknown): never => {
  throw new Error(messageOf(e));
};

/** Run a write; a refusal becomes a reply the view can show. */
const write = async (seq: number, run: () => Promise<unknown>): Promise<Reply> => {
  try {
    await run();
    return { ok: true, error: '', seq };
  } catch (e) {
    return { ok: false, error: messageOf(e), seq };
  }
};

const toIssue = (i: api.Issue): Issue => ({
  id: i.id,
  title: i.title,
  assignee: i.assignee ?? '',
  assigned: i.assignee !== null && i.assignee !== undefined,
});

const asTheme = (t: string): api.Theme => (t === 'dark' ? 'dark' : 'light');
const asDensity = (d: string): api.Density => (d === 'compact' ? 'compact' : 'comfortable');
const toSettings = (s: api.Settings): Result<'loadSettings'> => ({ name: s.name, theme: s.theme, density: s.density });

const sources: Sources = {
  loadIssues: async ([filter]) => {
    const rows = await api.fetchIssues(filter === 'closed' ? 'closed' : 'open').catch(fail);
    return { filter, items: rows.map(toIssue) };
  },
  loadIssue: async ([id]) => {
    const d = await api.fetchIssue(id).catch(fail);
    return d ? { found: true, id: d.id, title: d.title, body: d.body } : { found: false, id, title: '', body: '' };
  },
  loadComments: async ([id]) => {
    const cs = await api.fetchComments(id).catch(fail);
    return cs.map((c) => ({ author: c.author, text: c.text, sending: false }));
  },
  loadLabels: async ([id]) => {
    const ls = await api.fetchLabels(id).catch(fail);
    return [...ls];
  },
  searchHelp: async ([q]) => {
    const hits = await api.search(q).catch(fail);
    return { q, hits: hits.map((h) => ({ id: h.id, name: h.name })) };
  },
  loadHelpItem: async ([id]) => {
    const it = await api.fetchItem(id).catch(fail);
    return it ? { found: true, id: it.id, name: it.name, blurb: it.blurb } : { found: false, id, name: '', blurb: '' };
  },
  loadSettings: async () => toSettings(await api.loadSettings().catch(fail)),
  saveSettings: async ([name, theme, density]) =>
    toSettings(await api.saveSettings({ name, theme: asTheme(theme), density: asDensity(density) }).catch(fail)),

  assignIssue: ([id, user, seq]) => write(seq, () => api.assign(id, user)),
  renameIssue: ([id, title, seq]) => write(seq, () => api.renameIssue(id, title)),
  closeIssue: ([id, seq]) => write(seq, () => api.closeIssue(id)),
  postComment: ([id, author, text, seq]) => write(seq, () => api.addComment(id, author, text)),
  changeLabel: ([id, op, label, seq]) =>
    write(seq, () => (op === 'remove' ? api.removeLabel(id, label) : api.addLabel(id, label))),
  rowAction: ([op, id, user, seq]) =>
    write(seq, () => (op === 'close' ? api.closeIssue(id) : api.assign(id, user))),
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

// ---- Optimistic writes ----------------------------------------------------------------

/** A write still to show: not yet in an answer asked after its reply, and not declined. */
const showing = (w: Write): boolean => {
  if (w.answered) return false;
  const reply = w.reply as Reply | undefined;
  return reply === undefined || reply.ok;
};

type Change =
  | { kind: 'assign'; id: number; user: string }
  | { kind: 'close'; id: number }
  | { kind: 'rename'; id: number; title: string };

const issueChange = (w: Write): Change | null => {
  switch (w.source) {
    case 'assignIssue': {
      const [id, user] = w.args as Args<'assignIssue'>;
      return { kind: 'assign', id, user };
    }
    case 'rowAction': {
      const [op, id, user] = w.args as Args<'rowAction'>;
      return op === 'close' ? { kind: 'close', id } : { kind: 'assign', id, user };
    }
    case 'closeIssue': {
      const [id] = w.args as Args<'closeIssue'>;
      return { kind: 'close', id };
    }
    case 'renameIssue': {
      const [id, title] = w.args as Args<'renameIssue'>;
      return { kind: 'rename', id, title };
    }
    default:
      return null;
  }
};

const overlayIssues = (answer: Result<'loadIssues'>, writes: readonly Write[]): Result<'loadIssues'> => {
  let items = answer.items.map((i) => ({ ...i }));
  for (const w of writes) {
    if (!showing(w)) continue;
    const c = issueChange(w);
    if (!c) continue;
    if (c.kind === 'close') {
      if (answer.filter === 'open') items = items.filter((i) => i.id !== c.id);
    } else if (c.kind === 'assign') {
      items = items.map((i) => (i.id === c.id ? { ...i, assignee: c.user, assigned: true } : i));
    } else {
      items = items.map((i) => (i.id === c.id ? { ...i, title: c.title } : i));
    }
  }
  return { filter: answer.filter, items };
};

const overlayIssue = (answer: Result<'loadIssue'>, writes: readonly Write[]): Result<'loadIssue'> => {
  let shown = { ...answer };
  for (const w of writes) {
    if (!showing(w)) continue;
    const c = issueChange(w);
    if (c && c.kind === 'rename' && shown.found && c.id === shown.id) shown = { ...shown, title: c.title };
  }
  return shown;
};

const overlayComments = (id: number, answer: Result<'loadComments'>, writes: readonly Write[]): Result<'loadComments'> => {
  const shown: Comment[] = answer.map((c) => ({ ...c }));
  for (const w of writes) {
    if (w.source !== 'postComment' || !showing(w)) continue;
    const [issue, author, text] = w.args as Args<'postComment'>;
    if (issue !== id) continue;
    shown.push({ author, text, sending: w.reply === undefined });
  }
  return shown;
};

const overlayLabels = (id: number, answer: Result<'loadLabels'>, writes: readonly Write[]): Result<'loadLabels'> => {
  let shown = [...answer];
  for (const w of writes) {
    if (w.source !== 'changeLabel' || !showing(w)) continue;
    const [issue, op, label] = w.args as Args<'changeLabel'>;
    if (issue !== id) continue;
    if (op === 'remove') shown = shown.filter((l) => l !== label);
    else if (!shown.includes(label)) shown.push(label);
  }
  return shown;
};

export const overlay: Overlay = (source, args, answer, writes) => {
  switch (source) {
    case 'loadIssues':
      return overlayIssues(answer as Result<'loadIssues'>, writes) as never;
    case 'loadIssue':
      return overlayIssue(answer as Result<'loadIssue'>, writes) as never;
    case 'loadComments':
      return overlayComments((args as Args<'loadComments'>)[0], answer as Result<'loadComments'>, writes) as never;
    case 'loadLabels':
      return overlayLabels((args as Args<'loadLabels'>)[0], answer as Result<'loadLabels'>, writes) as never;
    default:
      return undefined;
  }
};
