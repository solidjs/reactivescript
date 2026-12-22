// Trusted browser sources for the issue desk. All app state lives in this
// module; the Contract view subscribes to it through the `watch*` streams and
// sends commands through the `cmd*` exports.
import * as api from './src/api.js';

type Issue = { id: number; title: string; assignee: string | null };
type IssueDetail = { id: number; title: string; body: string };
type Comment = { author: string; text: string };
type Hit = { id: number; name: string };
type Item = { id: number; name: string; blurb: string };
type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';
type Settings = { name: string; theme: Theme; density: Density };
type Load = 'idle' | 'loading' | 'ok' | 'error';

export type Ui = {
  issuesTab: string;
  listStatus: string;
  filterOpen: boolean;
  rowError: string;
  selected: boolean;
  detailStatus: string;
  detailLoaded: boolean;
  heading: string;
  body: string;
  assignError: string;
  renameError: string;
  closeError: string;
  postError: string;
  labelError: string;
  commentsStatus: string;
  labelsStatus: string;
  relatedStatus: string;
  resultsStatus: string;
  resultsLine: string;
  itemStatus: string;
  itemName: string;
  itemBlurb: string;
  itemFailed: boolean;
  loadStatus: string;
  loadFailed: boolean;
  settingsLoaded: boolean;
  savedLine: string;
  saveError: string;
  draftName: string;
  nameCount: string;
  nameError: string;
  preview: string;
};
export type IssueRow = { id: number; text: string };
export type CommentRow = { key: string; text: string };
export type LabelRow = { name: string };
export type RelatedRow = { id: number; name: string; q: string };
export type HitRow = { id: number; text: string };

const message = (e: unknown): string => {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
  return String(e);
};

let seq = 0;
const next = (): number => ++seq;

// ---------------------------------------------------------------- overlays
// Optimistic writes are kept per issue, outside any page, so a reply that
// lands after the page was left still settles the shared state (the count).
type Pending<T> = { seq: number; value: T };
type Committed<T> = { seq: number; value: T };

const assignPending = new Map<number, Pending<string>[]>();
const assignCommitted = new Map<number, Committed<string>>();
const renamePending = new Map<number, Pending<string>[]>();
const renameCommitted = new Map<number, Committed<string>>();
const closePending = new Map<number, number[]>();
const closeCommitted = new Map<number, number>();

function pushPending<T>(map: Map<number, Pending<T>[]>, id: number, p: Pending<T>) {
  const list = map.get(id) ?? [];
  list.push(p);
  map.set(id, list);
}
function dropPending<T>(map: Map<number, Pending<T>[]>, id: number, s: number) {
  const list = (map.get(id) ?? []).filter(p => p.seq !== s);
  if (list.length) map.set(id, list);
  else map.delete(id);
}
function commit<T>(map: Map<number, Committed<T>>, id: number, c: Committed<T>) {
  const old = map.get(id);
  if (!old || old.seq < c.seq) map.set(id, c);
}
/** the value shown for a field the server answered at `token` */
function overlaid(pending: Map<number, Pending<string>[]>, committed: Map<number, Committed<string>>, id: number, base: string | null, token: number): string | null {
  const p = pending.get(id);
  if (p && p.length) return p[p.length - 1].value;
  const c = committed.get(id);
  if (c && c.seq > token) return c.value;
  return base;
}
const assigneeOf = (r: Issue, token: number) => overlaid(assignPending, assignCommitted, r.id, r.assignee, token);
const titleOf = (id: number, title: string, token: number) => overlaid(renamePending, renameCommitted, id, title, token) ?? title;
const closedFor = (id: number, token: number) => {
  const p = closePending.get(id);
  if (p && p.length) return true;
  const c = closeCommitted.get(id);
  return c !== undefined && c > token;
};

// The last open-issues answer the issues page showed, for the tab's count.
let lastOpen: { ids: number[]; token: number } | null = null;

// ---------------------------------------------------------------- pages
type Sel = {
  id: number;
  detail: { state: Load | 'missing'; data: IssueDetail | null; error: string; token: number };
  comments: { state: Load; rows: Comment[]; error: string; token: number };
  posts: { key: string; author: string; text: string; sending: boolean }[];
  labels: { state: Load; rows: string[]; error: string; token: number; applied: number };
  labelOps: { seq: number; add: boolean; label: string }[];
  related: { state: Load; hits: Hit[]; error: string; title: string; token: number };
  errors: { assign: string; rename: string; close: string; post: string; label: string };
  latest: { assign: number; rename: number; close: number; post: number; label: number };
};
type IssuesPage = {
  filter: 'open' | 'closed';
  list: { state: Load; rows: Issue[]; error: string; token: number };
  rowError: string;
  rowLatest: number;
  sel: Sel | null;
};
type HelpPage = {
  query: string;
  search: { state: Load; error: string; token: number };
  shown: { q: string; hits: Hit[] } | null;
  selected: number | null;
  item: { state: Load | 'missing'; data: Item | null; error: string; token: number; id: number };
};
type SettingsPage = {
  load: { state: Load; error: string; token: number };
  saved: Settings | null;
  savedSeq: number;
  draft: Settings | null;
  saving: { seq: number; s: Settings } | null;
  saveError: string;
};

let tab: 'issues' | 'help' | 'settings' = 'issues';
let issues: IssuesPage | null = null;
let help: HelpPage | null = null;
let settings: SettingsPage | null = null;
let booted = false;

function boot() {
  if (booted) return;
  booted = true;
  startIssues();
}

function startIssues() {
  issues = { filter: 'open', list: { state: 'idle', rows: [], error: '', token: 0 }, rowError: '', rowLatest: 0, sel: null };
  loadList();
}
function startHelp() {
  help = { query: '', search: { state: 'idle', error: '', token: 0 }, shown: null, selected: null, item: { state: 'idle', data: null, error: '', token: 0, id: 0 } };
}
function startSettings() {
  settings = { load: { state: 'idle', error: '', token: 0 }, saved: null, savedSeq: 0, draft: null, saving: null, saveError: '' };
  loadSettingsNow();
}

// ---------------------------------------------------------------- issues
function loadList() {
  const page = issues;
  if (!page) return;
  const token = next();
  const filter = page.filter;
  page.list = { state: 'loading', rows: [], error: '', token };
  emit();
  api.fetchIssues(filter).then(
    rows => {
      if (issues !== page || page.list.token !== token) return;
      page.list = { state: 'ok', rows: Array.isArray(rows) ? rows : [], error: '', token };
      if (filter === 'open') lastOpen = { ids: page.list.rows.map(r => r.id), token };
      emit();
    },
    e => {
      if (issues !== page || page.list.token !== token) return;
      page.list = { state: 'error', rows: [], error: message(e), token };
      emit();
    },
  );
}

function visibleRows(page: IssuesPage): Issue[] {
  const { rows, token } = page.list;
  return rows
    .filter(r => !(page.filter === 'open' && closedFor(r.id, token)))
    .map(r => ({ id: r.id, title: titleOf(r.id, r.title, token), assignee: assigneeOf(r, token) }));
}

function currentSel(): Sel | null {
  return issues?.sel ?? null;
}
const live = (sel: Sel) => issues?.sel === sel;

function selectIssue(id: number) {
  const page = issues;
  if (!page) return;
  const sel: Sel = {
    id,
    detail: { state: 'idle', data: null, error: '', token: 0 },
    comments: { state: 'idle', rows: [], error: '', token: 0 },
    posts: [],
    labels: { state: 'idle', rows: [], error: '', token: 0, applied: 0 },
    labelOps: [],
    related: { state: 'idle', hits: [], error: '', title: '', token: 0 },
    errors: { assign: '', rename: '', close: '', post: '', label: '' },
    latest: { assign: 0, rename: 0, close: 0, post: 0, label: 0 },
  };
  page.sel = sel;
  loadDetail(sel);
  loadComments(sel);
  loadLabels(sel);
  emit();
}

function loadDetail(sel: Sel) {
  const token = next();
  sel.detail = { state: 'loading', data: null, error: '', token };
  emit();
  api.fetchIssue(sel.id).then(
    d => {
      if (!live(sel) || sel.detail.token !== token) return;
      if (d == null) sel.detail = { state: 'missing', data: null, error: '', token };
      else {
        sel.detail = { state: 'ok', data: d, error: '', token };
        if (sel.related.state === 'idle' || sel.related.title !== d.title) loadRelated(sel, d.title);
      }
      emit();
    },
    e => {
      if (!live(sel) || sel.detail.token !== token) return;
      sel.detail = { state: 'error', data: null, error: message(e), token };
      emit();
    },
  );
}

function loadComments(sel: Sel) {
  const token = next();
  sel.comments = { state: 'loading', rows: [], error: '', token };
  api.fetchComments(sel.id).then(
    rows => {
      if (!live(sel) || sel.comments.token !== token) return;
      sel.comments = { state: 'ok', rows: Array.isArray(rows) ? rows : [], error: '', token };
      emit();
    },
    e => {
      if (!live(sel) || sel.comments.token !== token) return;
      sel.comments = { state: 'error', rows: [], error: message(e), token };
      emit();
    },
  );
}

function loadLabels(sel: Sel) {
  const token = next();
  sel.labels = { state: 'loading', rows: [], error: '', token, applied: 0 };
  api.fetchLabels(sel.id).then(
    rows => {
      if (!live(sel) || sel.labels.token !== token) return;
      // A label write answered after this read began already holds newer labels.
      if (sel.labels.applied > token) return;
      sel.labels = { state: 'ok', rows: Array.isArray(rows) ? rows : [], error: '', token, applied: sel.labels.applied };
      emit();
    },
    e => {
      if (!live(sel) || sel.labels.token !== token) return;
      if (sel.labels.applied > token) return;
      sel.labels = { state: 'error', rows: [], error: message(e), token, applied: sel.labels.applied };
      emit();
    },
  );
}

function loadRelated(sel: Sel, title: string) {
  const token = next();
  sel.related = { state: 'loading', hits: [], error: '', title, token };
  api.search(title).then(
    hits => {
      if (!live(sel) || sel.related.token !== token) return;
      sel.related = { state: 'ok', hits: Array.isArray(hits) ? hits : [], error: '', title, token };
      emit();
    },
    e => {
      if (!live(sel) || sel.related.token !== token) return;
      sel.related = { state: 'error', hits: [], error: message(e), title, token };
      emit();
    },
  );
}

function shownLabels(sel: Sel): string[] {
  let ls = [...sel.labels.rows];
  for (const op of sel.labelOps) {
    if (op.add) {
      if (!ls.includes(op.label)) ls.push(op.label);
    } else ls = ls.filter(l => l !== op.label);
  }
  return ls;
}

/** assign issue `id`; `fromRow` reports a decline as a row error */
function doAssign(id: number, user: string, fromRow: boolean) {
  const page = issues;
  if (!page) return;
  const s = next();
  pushPending(assignPending, id, { seq: s, value: user });
  const sel = fromRow ? null : currentSel();
  if (fromRow) {
    page.rowLatest = s;
    page.rowError = '';
  } else if (sel) {
    sel.latest.assign = s;
    sel.errors.assign = '';
  }
  emit();
  api.assign(id, user).then(
    r => {
      dropPending(assignPending, id, s);
      commit(assignCommitted, id, { seq: s, value: r && typeof r.assignee === 'string' ? r.assignee : user });
      emit();
    },
    e => {
      dropPending(assignPending, id, s);
      if (fromRow) {
        if (issues === page) page.rowError = `row error: ${message(e)}`;
      } else if (sel && live(sel)) sel.errors.assign = message(e);
      emit();
    },
  );
}

function doClose(id: number, fromRow: boolean) {
  const page = issues;
  if (!page) return;
  if ((closePending.get(id) ?? []).length) return;
  const s = next();
  closePending.set(id, [s]);
  const sel = fromRow ? null : currentSel();
  if (fromRow) {
    page.rowLatest = s;
    page.rowError = '';
  } else if (sel) {
    sel.latest.close = s;
    sel.errors.close = '';
  }
  emit();
  const settle = () => {
    const left = (closePending.get(id) ?? []).filter(x => x !== s);
    if (left.length) closePending.set(id, left);
    else closePending.delete(id);
  };
  api.closeIssue(id).then(
    () => {
      settle();
      const old = closeCommitted.get(id);
      if (old === undefined || old < s) closeCommitted.set(id, s);
      emit();
    },
    e => {
      settle();
      if (fromRow) {
        if (issues === page) page.rowError = `row error: ${message(e)}`;
      } else if (sel && live(sel)) sel.errors.close = `close error: ${message(e)}`;
      emit();
    },
  );
}

// ---------------------------------------------------------------- help
function setQuery(raw: string) {
  const page = help;
  if (!page) return;
  const q = raw.trim();
  if (q === page.query) return;
  page.query = q;
  if (q.length < 2) {
    page.search = { state: 'idle', error: '', token: next() };
    page.shown = null;
    emit();
    return;
  }
  const token = next();
  page.search = { state: 'loading', error: '', token };
  emit();
  api.search(q).then(
    hits => {
      if (help !== page || page.search.token !== token) return;
      page.search = { state: 'ok', error: '', token };
      page.shown = { q, hits: Array.isArray(hits) ? hits : [] };
      emit();
    },
    e => {
      if (help !== page || page.search.token !== token) return;
      page.search = { state: 'error', error: message(e), token };
      page.shown = null;
      emit();
    },
  );
}

function selectHit(id: number) {
  const page = help;
  if (!page) return;
  page.selected = id;
  loadItem(page, id);
}

function loadItem(page: HelpPage, id: number) {
  const token = next();
  page.item = { state: 'loading', data: null, error: '', token, id };
  emit();
  api.fetchItem(id).then(
    it => {
      if (help !== page || page.item.token !== token) return;
      page.item = it == null ? { state: 'missing', data: null, error: '', token, id } : { state: 'ok', data: it, error: '', token, id };
      emit();
    },
    e => {
      if (help !== page || page.item.token !== token) return;
      page.item = { state: 'error', data: null, error: message(e), token, id };
      emit();
    },
  );
}

// ---------------------------------------------------------------- settings
function loadSettingsNow() {
  const page = settings;
  if (!page) return;
  const token = next();
  page.load = { state: 'loading', error: '', token };
  emit();
  api.loadSettings().then(
    s => {
      if (settings !== page || page.load.token !== token) return;
      page.load = { state: 'ok', error: '', token };
      if (page.savedSeq < token) {
        page.saved = { ...s };
        page.savedSeq = token;
      }
      if (!page.draft) page.draft = { ...s };
      emit();
    },
    e => {
      if (settings !== page || page.load.token !== token) return;
      page.load = { state: 'error', error: message(e), token };
      emit();
    },
  );
}

const nameProblem = (name: string): string => {
  if (name.length === 0) return 'Display name is required';
  if (name.length > 20) return `Display name must be at most 20 characters, not ${name.length}`;
  return '';
};

function saveNow() {
  const page = settings;
  if (!page || !page.draft) return;
  if (nameProblem(page.draft.name)) return;
  const s = next();
  const draft: Settings = { ...page.draft };
  page.saving = { seq: s, s: draft };
  page.saveError = '';
  emit();
  api.saveSettings({ ...draft }).then(
    r => {
      if (settings !== page) return;
      if (page.savedSeq < s) {
        page.saved = { ...r };
        page.savedSeq = s;
      }
      if (page.saving?.seq === s) page.saving = null;
      emit();
    },
    e => {
      if (settings !== page) return;
      if (page.saving?.seq === s) {
        page.saving = null;
        page.saveError = `Save failed: ${message(e)}`;
      }
      emit();
    },
  );
}

// ---------------------------------------------------------------- snapshots
function ui(): Ui {
  const ip = tab === 'issues' ? issues : null;
  const sel = ip?.sel ?? null;
  const hp = tab === 'help' ? help : null;
  const sp = tab === 'settings' ? settings : null;

  let count = 'Issues';
  if (lastOpen) {
    const token = lastOpen.token;
    count = `Issues (${lastOpen.ids.filter(id => !closedFor(id, token)).length})`;
  }

  let listStatus = '';
  if (ip) {
    if (ip.list.state === 'loading' || ip.list.state === 'idle') listStatus = `loading ${ip.filter} issues`;
    else if (ip.list.state === 'error') listStatus = `list error: ${ip.list.error}`;
  }

  let detailStatus = '';
  let heading = '';
  let body = '';
  if (sel) {
    const d = sel.detail;
    if (d.state === 'loading' || d.state === 'idle') detailStatus = `loading #${sel.id}`;
    else if (d.state === 'missing') detailStatus = `detail error: issue #${sel.id} not found`;
    else if (d.state === 'error') detailStatus = `detail error: ${d.error}`;
    else if (d.data) {
      heading = `#${d.data.id} ${titleOf(d.data.id, d.data.title, d.token)}`;
      body = d.data.body;
    }
  }
  const statusOf = (state: Load, what: string, err: string) =>
    state === 'loading' || state === 'idle' ? `loading ${what}` : state === 'error' ? `${what} error: ${err}` : '';

  let relatedStatus = '';
  if (sel) {
    const r = sel.related;
    if (r.state === 'loading' || r.state === 'idle') relatedStatus = 'finding related help';
    else if (r.state === 'error') relatedStatus = `related help failed: ${r.error}`;
    else if (r.hits.length === 0) relatedStatus = 'no related help';
  }

  let resultsStatus = '';
  let resultsLine = '';
  let itemStatus = '';
  let itemName = '';
  let itemBlurb = '';
  if (hp) {
    if (hp.query.length === 1) resultsStatus = `too short: ${hp.query}`;
    else if (hp.query.length >= 2) {
      if (hp.search.state === 'loading') resultsStatus = 'searching…';
      else if (hp.search.state === 'error') resultsStatus = `search failed: ${hp.search.error}`;
      if (hp.shown) resultsLine = `${hp.shown.hits.length} results for ${hp.shown.q}`;
    }
    const it = hp.item;
    if (hp.selected === null) itemStatus = 'pick a result';
    else if (it.state === 'loading' || it.state === 'idle') itemStatus = 'loading…';
    else if (it.state === 'missing') itemStatus = `item ${it.id} not found`;
    else if (it.state === 'error') itemStatus = `failed: ${it.error}`;
    else if (it.data) {
      itemName = it.data.name;
      itemBlurb = it.data.blurb;
    }
  }

  let loadStatus = '';
  let savedLine = '';
  let draftName = '';
  let nameCount = '';
  let nameError = '';
  let preview = '';
  if (sp) {
    if (sp.load.state === 'loading' || sp.load.state === 'idle') loadStatus = 'Loading settings…';
    else if (sp.load.state === 'error') loadStatus = `Could not load settings: ${sp.load.error}`;
    if (sp.saving) savedLine = `Saved: ${sp.saving.s.name} · ${sp.saving.s.theme} · ${sp.saving.s.density} (saving…)`;
    else if (sp.saved) savedLine = `Saved: ${sp.saved.name} · ${sp.saved.theme} · ${sp.saved.density}`;
    if (sp.draft) {
      draftName = sp.draft.name;
      nameCount = `${sp.draft.name.length}/20`;
      nameError = nameProblem(sp.draft.name);
      preview = `Preview: ${sp.draft.theme} / ${sp.draft.density}`;
    }
  }

  return {
    issuesTab: count,
    listStatus,
    filterOpen: ip ? ip.filter === 'open' : true,
    rowError: ip ? ip.rowError : '',
    selected: !!sel,
    detailStatus,
    detailLoaded: !!sel && sel.detail.state === 'ok',
    heading,
    body,
    assignError: sel ? sel.errors.assign : '',
    renameError: sel ? sel.errors.rename : '',
    closeError: sel ? sel.errors.close : '',
    postError: sel ? sel.errors.post : '',
    labelError: sel ? sel.errors.label : '',
    commentsStatus: sel ? statusOf(sel.comments.state, 'comments', sel.comments.error) : '',
    labelsStatus: sel ? statusOf(sel.labels.state, 'labels', sel.labels.error) : '',
    relatedStatus,
    resultsStatus,
    resultsLine,
    itemStatus,
    itemName,
    itemBlurb,
    itemFailed: !!hp && hp.selected !== null && hp.item.state === 'error',
    loadStatus,
    loadFailed: !!sp && sp.load.state === 'error',
    settingsLoaded: !!sp && !!sp.saved && !!sp.draft,
    savedLine,
    saveError: sp ? sp.saveError : '',
    draftName,
    nameCount,
    nameError,
    preview,
  };
}

function issueRows(): IssueRow[] {
  const ip = tab === 'issues' ? issues : null;
  if (!ip || ip.list.state !== 'ok') return [];
  return visibleRows(ip).map(r => ({ id: r.id, text: `#${r.id} ${r.title} (${r.assignee ?? 'unassigned'})` }));
}
function commentRows(): CommentRow[] {
  const sel = tab === 'issues' ? issues?.sel ?? null : null;
  if (!sel || sel.comments.state === 'loading' || sel.comments.state === 'idle') return [];
  const base = sel.comments.state === 'ok' ? sel.comments.rows.map((c, i) => ({ key: `c${i}`, text: `${c.author}: ${c.text}` })) : [];
  return base.concat(sel.posts.map(p => ({ key: p.key, text: `${p.author}: ${p.text}${p.sending ? ' (sending…)' : ''}` })));
}
function labelRows(): LabelRow[] {
  const sel = tab === 'issues' ? issues?.sel ?? null : null;
  if (!sel || sel.labels.state !== 'ok') return [];
  return shownLabels(sel).map(name => ({ name }));
}
function relatedRows(): RelatedRow[] {
  const sel = tab === 'issues' ? issues?.sel ?? null : null;
  if (!sel || sel.detail.state !== 'ok' || sel.related.state !== 'ok') return [];
  const q = sel.related.title;
  return sel.related.hits.slice(0, 3).map(h => ({ id: h.id, name: h.name, q }));
}
function hitRows(): HitRow[] {
  const hp = tab === 'help' ? help : null;
  if (!hp || hp.query.length < 2 || !hp.shown) return [];
  const selected = hp.selected;
  return hp.shown.hits.map(h => ({ id: h.id, text: `${selected === h.id ? '> ' : ''}${h.name}` }));
}

// ---------------------------------------------------------------- streams
// Each watch* source answers a ReadableStream of snapshots (an app-source read
// may stream its replies); the signature names the reply shape Contract checks.
type Sub = { send: () => void };
const subs = new Set<Sub>();
let scheduled = false;
function emit() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    for (const s of subs) s.send();
  });
}
function watch<T>(snap: () => T): ReadableStream<T> {
  boot();
  let sub: Sub | null = null;
  return new ReadableStream<T>({
    start(controller) {
      let last = '';
      const s: Sub = {
        send() {
          const v = snap();
          const key = JSON.stringify(v);
          if (key === last) return;
          last = key;
          try {
            controller.enqueue(v);
          } catch {
            subs.delete(s);
          }
        },
      };
      sub = s;
      subs.add(s);
      s.send();
    },
    cancel() {
      if (sub) subs.delete(sub);
    },
  });
}

export function watchUi(): Ui { return watch(ui) as unknown as Ui; }
export function watchIssues(): IssueRow[] { return watch(issueRows) as unknown as IssueRow[]; }
export function watchComments(): CommentRow[] { return watch(commentRows) as unknown as CommentRow[]; }
export function watchLabels(): LabelRow[] { return watch(labelRows) as unknown as LabelRow[]; }
export function watchRelated(): RelatedRow[] { return watch(relatedRows) as unknown as RelatedRow[]; }
export function watchHits(): HitRow[] { return watch(hitRows) as unknown as HitRow[]; }

// ---------------------------------------------------------------- commands
const done = (): boolean => {
  emit();
  return true;
};

export function cmdOpenTab(t: string): boolean {
  boot();
  if (t !== 'issues' && t !== 'help' && t !== 'settings') return true;
  if (t === tab) return true;
  tab = t;
  issues = null;
  help = null;
  settings = null;
  if (t === 'issues') startIssues();
  else if (t === 'help') startHelp();
  else startSettings();
  return done();
}
export function cmdFilter(f: string): boolean {
  boot();
  const page = issues;
  if (!page || (f !== 'open' && f !== 'closed') || f === page.filter) return true;
  page.filter = f;
  loadList();
  return done();
}
export function cmdSelect(id: number): boolean {
  boot();
  selectIssue(id);
  return done();
}
export function cmdRetryDetail(): boolean {
  const sel = currentSel();
  if (sel) loadDetail(sel);
  return done();
}
export function cmdAssign(user: string): boolean {
  const sel = currentSel();
  if (sel) doAssign(sel.id, user, false);
  return done();
}
export function cmdRowAssign(id: number, user: string): boolean {
  doAssign(id, user, true);
  return done();
}
export function cmdRename(raw: string): boolean {
  const sel = currentSel();
  const title = raw.trim();
  if (!sel || !title) return true;
  const id = sel.id;
  const s = next();
  pushPending(renamePending, id, { seq: s, value: title });
  sel.latest.rename = s;
  sel.errors.rename = '';
  emit();
  api.renameIssue(id, title).then(
    r => {
      dropPending(renamePending, id, s);
      commit(renameCommitted, id, { seq: s, value: r && typeof r.title === 'string' ? r.title : title });
      emit();
    },
    e => {
      dropPending(renamePending, id, s);
      if (live(sel)) sel.errors.rename = `rename error: ${message(e)}`;
      emit();
    },
  );
  return true;
}
export function cmdClose(): boolean {
  const sel = currentSel();
  if (sel) doClose(sel.id, false);
  return done();
}
export function cmdRowClose(id: number): boolean {
  doClose(id, true);
  return done();
}
export function cmdPost(user: string, raw: string): boolean {
  const sel = currentSel();
  const text = raw.trim();
  if (!sel || !text) return true;
  const s = next();
  const post = { key: `p${s}`, author: user, text, sending: true };
  sel.posts.push(post);
  sel.latest.post = s;
  sel.errors.post = '';
  emit();
  api.addComment(sel.id, user, text).then(
    c => {
      if (!live(sel)) return;
      if (c && typeof c.author === 'string' && typeof c.text === 'string') {
        post.author = c.author;
        post.text = c.text;
      }
      post.sending = false;
      emit();
    },
    e => {
      if (!live(sel)) return;
      sel.posts = sel.posts.filter(p => p !== post);
      sel.errors.post = `post error: ${message(e)}`;
      emit();
    },
  );
  return true;
}
function labelChange(add: boolean, raw: string) {
  const sel = currentSel();
  const label = raw.trim();
  if (!sel || !label) return;
  const shown = shownLabels(sel);
  if (add && shown.includes(label)) return;
  if (!add && !shown.includes(label)) return;
  const s = next();
  const op = { seq: s, add, label };
  sel.labelOps.push(op);
  sel.latest.label = s;
  sel.errors.label = '';
  emit();
  (add ? api.addLabel(sel.id, label) : api.removeLabel(sel.id, label)).then(
    rows => {
      if (!live(sel)) return;
      sel.labelOps = sel.labelOps.filter(o => o !== op);
      if (Array.isArray(rows) && sel.labels.applied < s) {
        sel.labels = { state: 'ok', rows, error: '', token: sel.labels.token, applied: s };
      }
      emit();
    },
    e => {
      if (!live(sel)) return;
      sel.labelOps = sel.labelOps.filter(o => o !== op);
      sel.errors.label = `label error: ${message(e)}`;
      emit();
    },
  );
}
export function cmdAddLabel(label: string): boolean {
  labelChange(true, label);
  return done();
}
export function cmdRemoveLabel(label: string): boolean {
  labelChange(false, label);
  return done();
}
export function cmdOpenRelated(id: number, q: string): boolean {
  boot();
  tab = 'help';
  issues = null;
  settings = null;
  startHelp();
  setQuery(q);
  selectHit(id);
  return done();
}
export function cmdQuery(q: string): boolean {
  setQuery(q);
  return done();
}
export function cmdSelectHit(id: number): boolean {
  selectHit(id);
  return done();
}
export function cmdRetryItem(): boolean {
  const page = help;
  if (page && page.selected !== null) loadItem(page, page.selected);
  return done();
}
export function cmdRetryLoad(): boolean {
  if (settings && settings.load.state !== 'loading') loadSettingsNow();
  return done();
}
export function cmdName(name: string): boolean {
  if (settings?.draft) settings.draft = { ...settings.draft, name };
  return done();
}
export function cmdTheme(theme: string): boolean {
  if (settings?.draft && (theme === 'light' || theme === 'dark')) settings.draft = { ...settings.draft, theme };
  return done();
}
export function cmdDensity(): boolean {
  if (settings?.draft) {
    const d = settings.draft;
    settings.draft = { ...d, density: d.density === 'compact' ? 'comfortable' : 'compact' };
  }
  return done();
}
export function cmdSave(): boolean {
  saveNow();
  return done();
}
