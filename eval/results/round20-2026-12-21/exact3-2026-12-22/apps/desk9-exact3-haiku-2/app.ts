import * as api from './src/api.js';

// Every answer carries its own error text, so the message the server gave reaches the page as
// data (a thrown error would reach it with the source's name in front). A write answers with the
// same reply, so a refusal runs its mutation's action and the overlay in app.contract drops it.
type Reply = { ok: boolean; error: string; name: string; theme: string; density: string };

const blank = { name: "", theme: "", density: "" };
const done = (): Reply => ({ ok: true, error: "", ...blank });
const refused = (e: unknown): Reply => ({ ok: false, error: errText(e), ...blank });
const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// The last list each filter answered, so a failed reload still counts what it last showed.
const lastIssues: Record<string, { id: number; title: string; assignee: string }[]> = {};

export async function listIssues(filter: string) {
  const key = filter === "closed" ? "closed" : "open";
  try {
    const rows = (await api.fetchIssues(key)).map(i => ({ id: i.id, title: i.title, assignee: i.assignee ?? "" }));
    lastIssues[key] = rows;
    return { err: "", rows };
  } catch (e) {
    return { err: errText(e), rows: lastIssues[key] ?? [] };
  }
}

export async function loadIssue(id: number) {
  try {
    const d = await api.fetchIssue(id);
    return d === null
      ? { err: "", found: false, id, title: "", body: "" }
      : { err: "", found: true, id: d.id, title: d.title, body: d.body };
  } catch (e) {
    return { err: errText(e), found: false, id, title: "", body: "" };
  }
}

export async function loadComments(id: number) {
  try {
    const cs = await api.fetchComments(id);
    return { err: "", rows: cs.map(c => ({ author: c.author, text: c.text })) };
  } catch (e) {
    return { err: errText(e), rows: [] as { author: string; text: string }[] };
  }
}

export async function loadLabels(id: number) {
  try {
    return { err: "", rows: await api.fetchLabels(id) };
  } catch (e) {
    return { err: errText(e), rows: [] as string[] };
  }
}

export async function searchHelp(q: string) {
  try {
    const hits = await api.search(q);
    return { err: "", rows: hits.map(h => ({ id: h.id, name: h.name })) };
  } catch (e) {
    return { err: errText(e), rows: [] as { id: number; name: string }[] };
  }
}

export async function loadItem(id: number) {
  try {
    const it = await api.fetchItem(id);
    return it === null
      ? { err: "", found: false, id, name: "", blurb: "" }
      : { err: "", found: true, id: it.id, name: it.name, blurb: it.blurb };
  } catch (e) {
    return { err: errText(e), found: false, id, name: "", blurb: "" };
  }
}

export async function readSettings() {
  try {
    const s = await api.loadSettings();
    return { err: "", name: s.name, theme: s.theme, density: s.density };
  } catch (e) {
    return { err: errText(e), name: "", theme: "", density: "" };
  }
}

export async function saveSettingsNow(name: string, theme: string, density: string): Promise<Reply> {
  try {
    const s = await api.saveSettings({
      name,
      theme: theme === "dark" ? "dark" : "light",
      density: density === "compact" ? "compact" : "comfortable",
    });
    return { ok: true, error: "", name: s.name, theme: s.theme, density: s.density };
  } catch (e) {
    return refused(e);
  }
}

export async function sendAssign(id: number, user: string): Promise<Reply> {
  try { await api.assign(id, user); return done(); } catch (e) { return refused(e); }
}

export async function sendRename(id: number, title: string): Promise<Reply> {
  try { await api.renameIssue(id, title); return done(); } catch (e) { return refused(e); }
}

export async function sendClose(id: number): Promise<Reply> {
  try { await api.closeIssue(id); return done(); } catch (e) { return refused(e); }
}

export async function sendComment(id: number, author: string, text: string): Promise<Reply> {
  try { await api.addComment(id, author, text); return done(); } catch (e) { return refused(e); }
}

export async function sendLabel(op: string, id: number, lbl: string): Promise<Reply> {
  try {
    if (op === "remove") await api.removeLabel(id, lbl);
    else await api.addLabel(id, lbl);
    return done();
  } catch (e) {
    return refused(e);
  }
}
