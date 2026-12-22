// Issue desk: the page state that the server shapes lives here, in one module
// shared by every source. Each page's view is a snapshot that Contract reads
// as a resource and re-reads whenever the store changes; every user command is a
// mutation that changes the store and asks the server. Optimistic changes are
// kept as pending operations over the server's last answer, so a decline only
// drops its own operation and an accept folds the answer into the base.
import * as api from './src/api.js';

type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';
type IssueRow = { id: number; title: string; assignee: string | null };
type Comment = { author: string; text: string };
type Hit = { id: number; name: string };

const message = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : 'unknown error';

// ---------------------------------------------------------------- server calls

let seq = 0;
const next = () => ++seq;

/**
 * Requests in flight. Each view reports `busy` while any are, and the page
 * re-reads its views on a short timer until they settle, so an answer shows
 * as soon as it arrives without polling an idle page.
 */
let inflight = 0;
function track<T>(request: Promise<T>): Promise<T> {
  inflight++;
  return request.finally(() => { inflight--; });
}
const busy = () => inflight > 0;

// ---------------------------------------------------------------- open-issue count

let countKnown = false;
let countValue = 0;

/** the open-issue count for the issues tab: the last count the open list showed */
export function countFeed(onIssues: boolean): { known: boolean; n: number; busy: boolean } {
  if (onIssues) updateCount();
  // Leaving the issues page discards it: late answers no longer touch it,
  // so the count keeps the number it last showed.
  else if (I.visit >= 0) I = freshIssues(-1);
  return { known: countKnown, n: countValue, busy: busy() };
}

// ---------------------------------------------------------------- issues page

type Op =
  | { seq: number; kind: 'assign'; id: number; value: string }
  | { seq: number; kind: 'rename'; id: number; value: string }
  | { seq: number; kind: 'close'; id: number };
type LabelOp = { seq: number; kind: 'add' | 'remove'; label: string };
type Post = { seq: number; author: string; text: string };
type Load = 'idle' | 'loading' | 'ok' | 'error';

function freshIssues(visit: number) {
  return {
    visit,
    filter: 'open' as 'open' | 'closed',
    list: 'loading' as Load,
    listError: '',
    listSeq: 0,
    base: [] as IssueRow[],
    ops: [] as Op[],
    rowError: '',
    // the selection: everything below belongs to the selected issue
    sel: 0,
    selTok: 0,
    detail: 'idle' as Load | 'missing',
    detailError: '',
    detailSeq: 0,
    title: '',
    body: '',
    assignError: '',
    renameError: '',
    closeError: '',
    postError: '',
    labelError: '',
    comments: 'idle' as Load,
    commentsError: '',
    commentList: [] as Comment[],
    posts: [] as Post[],
    labels: 'idle' as Load,
    labelsError: '',
    labelList: [] as string[],
    labelOps: [] as LabelOp[],
    related: 'idle' as Load,
    relatedError: '',
    relatedQuery: '',
    relatedSeq: 0,
    relatedHits: [] as Hit[],
  };
}

let I = freshIssues(-1);

function shownRows(): IssueRow[] {
  const rows: IssueRow[] = [];
  for (const row of I.base) {
    const r = { ...row };
    let hidden = false;
    for (const op of I.ops) {
      if (op.id !== row.id) continue;
      if (op.kind === 'assign') r.assignee = op.value;
      else if (op.kind === 'rename') r.title = op.value;
      else if (op.kind === 'close' && I.filter === 'open') hidden = true;
    }
    if (!hidden) rows.push(r);
  }
  return rows;
}

function shownTitle(): string {
  let title = I.title;
  for (const op of I.ops) if (op.id === I.sel && op.kind === 'rename') title = op.value;
  return title;
}

function shownLabels(): string[] {
  let labels = [...I.labelList];
  for (const op of I.labelOps) {
    if (op.kind === 'add') { if (!labels.includes(op.label)) labels.push(op.label); }
    else labels = labels.filter(l => l !== op.label);
  }
  return labels;
}

/** the count follows the open list while the issues page shows it loaded */
function updateCount() {
  if (I.visit < 0 || I.filter !== 'open' || I.list !== 'ok') return;
  countKnown = true;
  countValue = shownRows().length;
}

function issuesSnapshot() {
  const rows = shownRows();
  updateCount();
  const listText =
    I.list === 'loading' ? `loading ${I.filter} issues`
    : I.list === 'error' ? `list error: ${I.listError}`
    : rows.length === 0 ? `no ${I.filter} issues`
    : '';
  let detailText = 'select an issue';
  if (I.sel) {
    detailText =
      I.detail === 'ok' ? `#${I.sel} ${shownTitle()}`
      : I.detail === 'missing' ? `detail error: issue #${I.sel} not found`
      : I.detail === 'error' ? `detail error: ${I.detailError}`
      : `loading #${I.sel}`;
  }
  const comments = I.comments === 'ok'
    ? [
        ...I.commentList.map((c, i) => ({ key: `c${i}`, text: `${c.author}: ${c.text}` })),
        ...I.posts.map(p => ({ key: `p${p.seq}`, text: `${p.author}: ${p.text} (sending…)` })),
      ]
    : [];
  const relatedText =
    I.related === 'error' ? `related help failed: ${I.relatedError}`
    : I.related !== 'ok' ? 'finding related help'
    : I.relatedHits.length === 0 ? 'no related help'
    : '';
  return {
    busy: busy(),
    filter: I.filter,
    listText,
    rows: I.list === 'ok'
      ? rows.map(r => ({ id: r.id, text: `#${r.id} ${r.title} (${r.assignee ?? 'unassigned'})` }))
      : [],
    rowError: I.rowError ? `row error: ${I.rowError}` : '',
    selected: I.sel,
    detailText,
    detailOk: I.sel !== 0 && I.detail === 'ok',
    body: I.sel !== 0 && I.detail === 'ok' ? I.body : '',
    assignError: I.assignError ? `assign error: ${I.assignError}` : '',
    renameError: I.renameError ? `rename error: ${I.renameError}` : '',
    closeError: I.closeError ? `close error: ${I.closeError}` : '',
    postError: I.postError ? `post error: ${I.postError}` : '',
    labelError: I.labelError ? `label error: ${I.labelError}` : '',
    commentsText:
      I.comments === 'error' ? `comments error: ${I.commentsError}`
      : I.comments === 'ok' ? (comments.length === 0 ? 'no comments yet' : '')
      : 'loading comments',
    comments,
    labelsText:
      I.labels === 'error' ? `labels error: ${I.labelsError}`
      : I.labels === 'ok' ? ''
      : 'loading labels',
    labels: I.labels === 'ok' ? shownLabels() : [],
    relatedQuery: I.relatedQuery,
    relatedText,
    related: I.related === 'ok' ? I.relatedHits.slice(0, 3) : [],
  };
}


function loadList() {
  const visit = I.visit;
  const filter = I.filter;
  const mine = (I.listSeq = next());
  I.list = 'loading';
  I.listError = '';
  I.base = [];
  track(api.fetchIssues(filter)).then(
    rows => {
      if (I.visit !== visit || I.listSeq !== mine) return;
      I.base = Array.isArray(rows) ? rows : [];
      I.list = 'ok';
    },
    e => {
      if (I.visit !== visit || I.listSeq !== mine) return;
      I.list = 'error';
      I.listError = message(e);
    },
  );
}

/** the issues page, from its opening (each new `visit` starts it again) */
export function issuesFeed(visit: number) {
  if (I.visit !== visit) {
    I = freshIssues(visit);
    loadList();
  }
  return issuesSnapshot();
}

export function setFilter(filter: string): boolean {
  const f = filter === 'closed' ? 'closed' : 'open';
  if (f === I.filter && I.list !== 'error') return true;
  I.filter = f;
  loadList();
  return true;
}

function loadDetail() {
  const { visit, sel: id, selTok: tok } = I;
  const mine = (I.detailSeq = next());
  I.detail = 'loading';
  I.detailError = '';
  const live = () => I.visit === visit && I.selTok === tok && I.detailSeq === mine;
  track(api.fetchIssue(id)).then(
    d => {
      if (!live()) return;
      if (d == null) {
        I.detail = 'missing';
      } else {
        I.detail = 'ok';
        I.title = d.title;
        I.body = d.body;
        if (I.related === 'idle' || I.relatedQuery !== d.title) loadRelated(d.title);
      }
    },
    e => {
      if (!live()) return;
      I.detail = 'error';
      I.detailError = message(e);
    },
  );
}

function loadRelated(query: string) {
  const { visit, selTok: tok } = I;
  const mine = (I.relatedSeq = next());
  I.related = 'loading';
  I.relatedQuery = query;
  I.relatedHits = [];
  I.relatedError = '';
  const live = () => I.visit === visit && I.selTok === tok && I.relatedSeq === mine;
  track(api.search(query)).then(
    hits => {
      if (!live()) return;
      I.related = 'ok';
      I.relatedHits = Array.isArray(hits) ? hits : [];
    },
    e => {
      if (!live()) return;
      I.related = 'error';
      I.relatedError = message(e);
    },
  );
}

function loadComments() {
  const { visit, sel: id, selTok: tok } = I;
  I.comments = 'loading';
  track(api.fetchComments(id)).then(
    list => {
      if (I.visit !== visit || I.selTok !== tok) return;
      I.comments = 'ok';
      I.commentList = Array.isArray(list) ? list : [];
    },
    e => {
      if (I.visit !== visit || I.selTok !== tok) return;
      I.comments = 'error';
      I.commentsError = message(e);
    },
  );
}

function loadLabels() {
  const { visit, sel: id, selTok: tok } = I;
  I.labels = 'loading';
  track(api.fetchLabels(id)).then(
    list => {
      if (I.visit !== visit || I.selTok !== tok) return;
      I.labels = 'ok';
      I.labelList = Array.isArray(list) ? list : [];
    },
    e => {
      if (I.visit !== visit || I.selTok !== tok) return;
      I.labels = 'error';
      I.labelsError = message(e);
    },
  );
}

export function selectIssue(id: number): boolean {
  if (!id || id === I.sel) return true;
  I.sel = id;
  I.selTok = next();
  I.title = '';
  I.body = '';
  I.assignError = I.renameError = I.closeError = I.postError = I.labelError = '';
  I.commentList = [];
  I.posts = [];
  I.labelList = [];
  I.labelOps = [];
  I.related = 'idle';
  I.relatedQuery = '';
  I.relatedHits = [];
  loadDetail();
  loadComments();
  loadLabels();
  return true;
}

export function retryIssue(): boolean {
  if (I.sel) loadDetail();
  return true;
}

/** an optimistic issue operation: shown at once, dropped when it settles */
function issueOp(op: Op, call: Promise<unknown>, onOk: (reply: any) => void, onFail: (msg: string) => void) {
  const visit = I.visit;
  I.ops.push(op);
  const drop = () => { I.ops = I.ops.filter(o => o.seq !== op.seq); };
  call.then(
    reply => {
      if (I.visit !== visit) return;
      onOk(reply);
      drop();
    },
    e => {
      if (I.visit !== visit) return;
      drop();
      onFail(message(e));
    },
  );
}

function doAssign(id: number, user: string, fromRow: boolean) {
  const tok = I.selTok;
  if (fromRow) I.rowError = ''; else I.assignError = '';
  issueOp(
    { seq: next(), kind: 'assign', id, value: user },
    track(api.assign(id, user)),
    reply => {
      const assignee = reply && typeof reply.assignee === 'string' ? reply.assignee : user;
      I.base = I.base.map(r => (r.id === id ? { ...r, assignee } : r));
    },
    msg => {
      if (fromRow) I.rowError = msg;
      else if (I.selTok === tok) I.assignError = msg;
    },
  );
}

function doClose(id: number, fromRow: boolean) {
  const tok = I.selTok;
  const filter = I.filter;
  if (fromRow) I.rowError = ''; else I.closeError = '';
  issueOp(
    { seq: next(), kind: 'close', id },
    track(api.closeIssue(id)),
    () => {
      if (filter === 'open' && I.filter === 'open') I.base = I.base.filter(r => r.id !== id);
    },
    msg => {
      if (fromRow) I.rowError = msg;
      else if (I.selTok === tok) I.closeError = msg;
    },
  );
}

export function assignSelected(user: string): boolean {
  if (I.sel && user !== '') doAssign(I.sel, user, false);
  return true;
}

export function assignRow(id: number, user: string): boolean {
  if (id && user !== '') doAssign(id, user, true);
  return true;
}

export function closeSelected(): boolean {
  if (I.sel) doClose(I.sel, false);
  return true;
}

export function closeRow(id: number): boolean {
  if (id) doClose(id, true);
  return true;
}

export function renameSelected(title: string): boolean {
  const id = I.sel;
  const t = title.trim();
  if (!id || t === '') return true;
  const tok = I.selTok;
  I.renameError = '';
  issueOp(
    { seq: next(), kind: 'rename', id, value: t },
    track(api.renameIssue(id, t)),
    reply => {
      const newTitle = reply && typeof reply.title === 'string' ? reply.title : t;
      I.base = I.base.map(r => (r.id === id ? { ...r, title: newTitle } : r));
      if (I.sel === id && I.selTok === tok) I.title = newTitle;
    },
    msg => {
      if (I.selTok === tok) I.renameError = msg;
    },
  );
  return true;
}

export function postComment(user: string, text: string): boolean {
  const id = I.sel;
  const t = text.trim();
  if (!id || t === '') return true;
  const { visit, selTok: tok } = I;
  const post: Post = { seq: next(), author: user, text: t };
  I.postError = '';
  I.posts.push(post);
  const live = () => I.visit === visit && I.selTok === tok;
  const drop = () => { I.posts = I.posts.filter(p => p.seq !== post.seq); };
  track(api.addComment(id, user, t)).then(
    reply => {
      if (!live()) return;
      drop();
      const c = reply && typeof reply.author === 'string' && typeof reply.text === 'string'
        ? { author: reply.author, text: reply.text }
        : { author: user, text: t };
      I.commentList = [...I.commentList, c];
    },
    e => {
      if (!live()) return;
      drop();
      I.postError = message(e);
    },
  );
  return true;
}

function labelOp(kind: 'add' | 'remove', label: string) {
  const id = I.sel;
  const { visit, selTok: tok } = I;
  const op: LabelOp = { seq: next(), kind, label };
  I.labelError = '';
  I.labelOps.push(op);
  const live = () => I.visit === visit && I.selTok === tok;
  const drop = () => { I.labelOps = I.labelOps.filter(o => o.seq !== op.seq); };
  const call = kind === 'add' ? track(api.addLabel(id, label)) : track(api.removeLabel(id, label));
  call.then(
    labels => {
      if (!live()) return;
      drop();
      if (Array.isArray(labels)) I.labelList = labels;
      else if (kind === 'add') { if (!I.labelList.includes(label)) I.labelList = [...I.labelList, label]; }
      else I.labelList = I.labelList.filter(l => l !== label);
    },
    e => {
      if (!live()) return;
      drop();
      I.labelError = message(e);
    },
  );
}

export function addIssueLabel(label: string): boolean {
  const l = label.trim();
  if (!I.sel || l === '' || shownLabels().includes(l)) return true;
  labelOp('add', l);
  return true;
}

export function removeIssueLabel(label: string): boolean {
  if (!I.sel || !shownLabels().includes(label)) return true;
  labelOp('remove', label);
  return true;
}

// ---------------------------------------------------------------- help page

function freshHelp(visit: number) {
  return {
    visit,
    query: '',
    search: 'idle' as Load,
    searchError: '',
    searchSeq: 0,
    resultQuery: '',
    hits: [] as Hit[],
    sel: 0,
    item: 'idle' as Load | 'missing',
    itemError: '',
    itemSeq: 0,
    itemName: '',
    itemBlurb: '',
  };
}

let H = freshHelp(-1);

function helpSnapshot() {
  const q = H.query;
  let resultsText = '';
  let showHits = false;
  if (q.length === 1) resultsText = `too short: ${q}`;
  else if (q.length >= 2) {
    if (H.search === 'loading') { resultsText = 'searching…'; showHits = true; }
    else if (H.search === 'error') resultsText = `search failed: ${H.searchError}`;
    else if (H.search === 'ok') showHits = true;
  }
  const hasResults = showHits && H.resultQuery !== '';
  let itemText = 'pick a result';
  if (H.sel) {
    itemText =
      H.item === 'ok' ? H.itemName
      : H.item === 'missing' ? `item ${H.sel} not found`
      : H.item === 'error' ? `failed: ${H.itemError}`
      : 'loading…';
  }
  return {
    busy: busy(),
    resultsText,
    countLine: hasResults ? `${H.hits.length} results for ${H.resultQuery}` : '',
    hits: hasResults ? H.hits.map(h => ({ id: h.id, text: h.id === H.sel ? `> ${h.name}` : h.name })) : [],
    selected: H.sel,
    itemText,
    itemBlurb: H.sel && H.item === 'ok' ? H.itemBlurb : '',
    itemFailed: H.sel !== 0 && H.item === 'error',
  };
}


function runSearch() {
  const q = H.query;
  if (q.length < 2) {
    H.searchSeq = next();
    H.search = 'idle';
    H.resultQuery = '';
    H.hits = [];
    return;
  }
  const visit = H.visit;
  const mine = (H.searchSeq = next());
  H.search = 'loading';
  track(api.search(q)).then(
    hits => {
      if (H.visit !== visit || H.searchSeq !== mine) return;
      H.search = 'ok';
      H.resultQuery = q;
      H.hits = Array.isArray(hits) ? hits : [];
    },
    e => {
      if (H.visit !== visit || H.searchSeq !== mine) return;
      H.search = 'error';
      H.searchError = message(e);
      H.resultQuery = '';
      H.hits = [];
    },
  );
}

function loadItem() {
  const { visit, sel: id } = H;
  const mine = (H.itemSeq = next());
  H.item = 'loading';
  H.itemError = '';
  const live = () => H.visit === visit && H.itemSeq === mine;
  track(api.fetchItem(id)).then(
    item => {
      if (!live()) return;
      if (item == null) H.item = 'missing';
      else { H.item = 'ok'; H.itemName = item.name; H.itemBlurb = item.blurb; }
    },
    e => {
      if (!live()) return;
      H.item = 'error';
      H.itemError = message(e);
    },
  );
}

/** the help page from its opening; `query` and `pick` seed it (an opened related hit) */
export function helpFeed(visit: number, query: string, pick: number) {
  if (H.visit !== visit) {
    H = freshHelp(visit);
    H.query = query;
    if (query !== '') runSearch();
    if (pick) { H.sel = pick; loadItem(); }
  }
  return helpSnapshot();
}

export function setQuery(visit: number, query: string): boolean {
  if (H.visit !== visit || H.query === query) return true;
  H.query = query;
  runSearch();
  return true;
}

export function pickHit(id: number): boolean {
  if (!id || id === H.sel) return true;
  H.sel = id;
  loadItem();
  return true;
}

export function retryItem(): boolean {
  if (H.sel) loadItem();
  return true;
}

// ---------------------------------------------------------------- settings page

type Settings = { name: string; theme: Theme; density: Density };

function freshSettings(visit: number) {
  return {
    visit,
    load: 'loading' as Load,
    loadError: '',
    loadSeq: 0,
    loaded: null as Settings | null,
    saved: null as Settings | null,
    saving: null as { seq: number; s: Settings } | null,
    saveError: '',
  };
}

let S = freshSettings(-1);

const line = (s: Settings) => `${s.name} · ${s.theme} · ${s.density}`;

function settingsSnapshot() {
  const loaded = S.loaded;
  const savedLine = S.saving
    ? `Saved: ${line(S.saving.s)} (saving…)`
    : S.saved ? `Saved: ${line(S.saved)}` : '';
  return {
    busy: busy(),
    state: S.load,
    loadText:
      S.load === 'error' ? `Could not load settings: ${S.loadError}`
      : S.load === 'ok' ? '' : 'Loading settings…',
    loadedName: loaded ? loaded.name : '',
    loadedTheme: loaded ? loaded.theme : 'light',
    loadedDensity: loaded ? loaded.density : 'comfortable',
    savedLine,
    saveError: S.saveError ? `Save failed: ${S.saveError}` : '',
  };
}


function loadSettingsNow() {
  const visit = S.visit;
  const mine = (S.loadSeq = next());
  S.load = 'loading';
  S.loadError = '';
  track(api.loadSettings()).then(
    s => {
      if (S.visit !== visit || S.loadSeq !== mine) return;
      S.load = 'ok';
      S.loaded = { ...s };
      S.saved = { ...s };
    },
    e => {
      if (S.visit !== visit || S.loadSeq !== mine) return;
      S.load = 'error';
      S.loadError = message(e);
    },
  );
}

export function settingsFeed(visit: number) {
  if (S.visit !== visit) {
    S = freshSettings(visit);
    loadSettingsNow();
  }
  return settingsSnapshot();
}

export function retrySettings(): boolean {
  if (S.load === 'error') loadSettingsNow();
  return true;
}

export function saveDraft(name: string, theme: string, density: string): boolean {
  if (S.load !== 'ok' || name.length === 0 || name.length > 20) return true;
  const s: Settings = {
    name,
    theme: theme === 'dark' ? 'dark' : 'light',
    density: density === 'compact' ? 'compact' : 'comfortable',
  };
  const visit = S.visit;
  const mine = next();
  S.saving = { seq: mine, s };
  S.saveError = '';
  track(api.saveSettings(s)).then(
    reply => {
      if (S.visit !== visit) return;
      S.saved = reply && typeof reply.name === 'string' ? { ...reply } : s;
      if (S.saving && S.saving.seq === mine) S.saving = null;
    },
    e => {
      if (S.visit !== visit) return;
      if (S.saving && S.saving.seq === mine) {
        S.saving = null;
        S.saveError = message(e);
      }
    },
  );
  return true;
}
