// The desk's data module: each source calls the backend (src/api.js) and answers exactly its
// shape. Reads let a backend failure through, so the resource fails and keeps its last answer;
// writes answer a refusal as a reply (`ok: false`) carrying the server's message. The overlay
// shows each write at once, until the server declines it or a read after it has it.
import type { Answer, Overlay, Result, Sources } from './app.contract.d.ts';
import * as api from './src/api.js';

export const grants = '';

type Issue = Result<'loadIssues'>['items'][number];
type Detail = Result<'loadIssue'>;
type Comment = Result<'loadComments'>[number];
type Reply = Result<'assignIssue'>;

const messageOf = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : 'something went wrong';

const theme = (v: string): 'light' | 'dark' => (v === 'dark' ? 'dark' : 'light');
const density = (v: string): 'comfortable' | 'compact' => (v === 'compact' ? 'compact' : 'comfortable');

async function write(tok: number, run: () => Promise<unknown>): Promise<Reply> {
  try {
    await run();
    return { ok: true, error: '', tok };
  } catch (e) {
    return { ok: false, error: messageOf(e), tok };
  }
}

const sources: Sources = {
  loadIssues: async ([filter]): Promise<Result<'loadIssues'>> => {
    const rows = await api.fetchIssues(filter === 'closed' ? 'closed' : 'open');
    return {
      loaded: true,
      items: rows.map((r) => ({ id: r.id, title: r.title, assignee: r.assignee ?? '' })),
    };
  },
  loadIssue: async ([id]): Promise<Result<'loadIssue'>> => {
    const d = await api.fetchIssue(id);
    return d ? { found: true, id: d.id, title: d.title, body: d.body } : { found: false, id, title: '', body: '' };
  },
  loadComments: async ([id]): Promise<Result<'loadComments'>> =>
    (await api.fetchComments(id)).map((c) => ({ author: c.author, text: c.text, sending: false })),
  loadLabels: async ([id]): Promise<Result<'loadLabels'>> => [...(await api.fetchLabels(id))],
  findHits: async ([q, gen]): Promise<Result<'findHits'>> => ({
    q,
    gen,
    hits: (await api.search(q)).map((h) => ({ id: h.id, name: h.name })),
  }),
  loadItem: async ([id]): Promise<Result<'loadItem'>> => {
    const it = await api.fetchItem(id);
    return it ? { found: true, id: it.id, name: it.name, blurb: it.blurb } : { found: false, id, name: '', blurb: '' };
  },
  loadPrefs: async (): Promise<Result<'loadPrefs'>> => {
    const s = await api.loadSettings();
    return { name: s.name, theme: s.theme, density: s.density };
  },

  assignIssue: ([id, user, tok]) => write(tok, () => api.assign(id, user)),
  renameIssue: ([id, title, tok]) => write(tok, () => api.renameIssue(id, title)),
  closeIssue: ([id, tok]) => write(tok, () => api.closeIssue(id)),
  addComment: ([id, author, text, tok]) => write(tok, () => api.addComment(id, author, text)),
  addLabel: ([id, label, tok]) => write(tok, () => api.addLabel(id, label)),
  removeLabel: ([id, label, tok]) => write(tok, () => api.removeLabel(id, label)),
  saveSettings: async ([name, th, de, tok]): Promise<Result<'saveSettings'>> => {
    try {
      const s = await api.saveSettings({ name, theme: theme(th), density: density(de) });
      return { ok: true, error: '', tok, name: s.name, theme: s.theme, density: s.density };
    } catch (e) {
      return { ok: false, error: messageOf(e), tok, name, theme: th, density: de };
    }
  },
};
export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);

type Write = Parameters<Overlay>[3][number];

/** a write still to show: not declined, and not yet in an answer asked after its reply */
const live = (w: Write): boolean => {
  if (w.answered) return false;
  const reply = w.reply as { ok?: boolean } | undefined;
  return !(reply && reply.ok === false);
};

export const overlay: Overlay = (source, args, answer, writes) => {
  if (source === 'loadIssues') {
    const filter = args[0] as string;
    const list = answer as Result<'loadIssues'>;
    let items: Issue[] = list.items.map((i) => ({ ...i }));
    for (const w of writes) {
      if (!live(w)) continue;
      const id = (w.args as unknown[])[0] as number;
      if (w.source === 'assignIssue') {
        const user = (w.args as unknown[])[1] as string;
        items = items.map((i) => (i.id === id ? { ...i, assignee: user } : i));
      } else if (w.source === 'renameIssue') {
        const title = (w.args as unknown[])[1] as string;
        items = items.map((i) => (i.id === id ? { ...i, title } : i));
      } else if (w.source === 'closeIssue' && filter === 'open') {
        items = items.filter((i) => i.id !== id);
      }
    }
    return { loaded: list.loaded, items } as never;
  }
  if (source === 'loadIssue') {
    const d = answer as Detail;
    if (!d.found) return undefined;
    let title = d.title;
    for (const w of writes) {
      if (!live(w) || w.source !== 'renameIssue') continue;
      const [id, t] = w.args as unknown as [number, string];
      if (id === d.id) title = t;
    }
    return { ...d, title } as never;
  }
  if (source === 'loadComments') {
    const issue = args[0] as number;
    const shown: Comment[] = (answer as Comment[]).map((c) => ({ ...c }));
    for (const w of writes) {
      if (!live(w) || w.source !== 'addComment') continue;
      const [id, author, text] = w.args as unknown as [number, string, string];
      if (id !== issue) continue;
      shown.push({ author, text, sending: w.reply === undefined });
    }
    return shown as never;
  }
  if (source === 'loadLabels') {
    const issue = args[0] as number;
    let shown = [...(answer as string[])];
    for (const w of writes) {
      if (!live(w)) continue;
      const [id, label] = w.args as unknown as [number, string];
      if (id !== issue) continue;
      if (w.source === 'addLabel') {
        if (!shown.includes(label)) shown = [...shown, label];
      } else if (w.source === 'removeLabel') {
        shown = shown.filter((l) => l !== label);
      }
    }
    return shown as never;
  }
  return undefined;
};
