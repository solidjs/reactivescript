import * as api from './src/api.js';

type Issues = Awaited<ReturnType<typeof api.fetchIssues>>;

const msgOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// Reads never throw: a failure comes back as `error`, so the page shows the server's own
// message. The open list keeps its last good answer, so the count survives a failed reload.
let lastOpen: { ready: boolean; items: Issues } = { ready: false, items: [] };

export async function openIssues(_gen: number) {
  try {
    lastOpen = { ready: true, items: await api.fetchIssues('open') };
    return { ...lastOpen, error: '' };
  } catch (e) {
    return { ...lastOpen, error: msgOf(e) };
  }
}

export async function closedIssues(_gen: number) {
  try {
    return { ready: true, items: await api.fetchIssues('closed'), error: '' };
  } catch (e) {
    return { ready: false, items: [] as Issues, error: msgOf(e) };
  }
}

export async function detailOf(id: number, _gen: number) {
  try {
    const d = await api.fetchIssue(id);
    if (d === null) return { found: false, id, title: '', body: '', error: '' };
    return { found: true, id, title: d.title, body: d.body, error: '' };
  } catch (e) {
    return { found: false, id, title: '', body: '', error: msgOf(e) };
  }
}

export async function commentsOf(id: number, _gen: number) {
  try {
    return { items: await api.fetchComments(id), error: '' };
  } catch (e) {
    return { items: [], error: msgOf(e) };
  }
}

export async function labelsOf(id: number, _gen: number) {
  try {
    return { items: await api.fetchLabels(id), error: '' };
  } catch (e) {
    return { items: [] as string[], error: msgOf(e) };
  }
}

// Every write runs through one queued mutation. It never rejects: a refusal is a reply
// with ok false, so Contract's `then` sees every answer and can settle the optimistic row.
export async function runOp(kind: string, origin: string, seq: number, id: number, who: string, value: string) {
  const base = { seq, kind, origin, id };
  try {
    switch (kind) {
      case 'assign': await api.assign(id, who); break;
      case 'rename': await api.renameIssue(id, value); break;
      case 'close': await api.closeIssue(id); break;
      case 'comment': await api.addComment(id, who, value); break;
      case 'addLabel': await api.addLabel(id, value); break;
      case 'removeLabel': await api.removeLabel(id, value); break;
      default: throw new Error(`unknown operation ${kind}`);
    }
    return { ...base, ok: true, message: '' };
  } catch (e) {
    return { ...base, ok: false, message: msgOf(e) };
  }
}

// Help
export async function searchRelated(q: string, _gen: number) {
  try {
    return { items: await api.search(q), error: '' };
  } catch (e) {
    return { items: [] as { id: number; name: string }[], error: msgOf(e) };
  }
}

export async function searchHelp(q: string, _gen: number) {
  try {
    return { items: await api.search(q), error: '' };
  } catch (e) {
    return { items: [] as { id: number; name: string }[], error: msgOf(e) };
  }
}

export async function itemOf(id: number, _gen: number) {
  try {
    const it = await api.fetchItem(id);
    if (it === null) return { found: false, id, name: '', blurb: '', error: '' };
    return { found: true, id, name: it.name, blurb: it.blurb, error: '' };
  } catch (e) {
    return { found: false, id, name: '', blurb: '', error: msgOf(e) };
  }
}

// Settings
export async function loadPrefs(_gen: number) {
  try {
    const s = await api.loadSettings();
    return { ready: true, name: s.name, theme: s.theme, density: s.density, error: '' };
  } catch (e) {
    return { ready: false, name: '', theme: '', density: '', error: msgOf(e) };
  }
}

export async function saveSettingsFor(name: string, theme: string, density: string) {
  try {
    const s = await api.saveSettings({ name, theme, density } as Parameters<typeof api.saveSettings>[0]);
    return { ok: true, message: '', name: s.name, theme: s.theme, density: s.density };
  } catch (e) {
    return { ok: false, message: msgOf(e), name: '', theme: '', density: '' };
  }
}
