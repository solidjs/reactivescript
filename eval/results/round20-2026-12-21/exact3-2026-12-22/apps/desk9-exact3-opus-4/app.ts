import * as api from './src/api.js';

// ---------------------------------------------------------------------------
// The desk keeps one store in this module. Contract subscribes to it with the
// `deskView()` stream and sends each user event with one of the `do*` exports.
// Every request captures the page generation (and its own request token), so a
// late answer for a discarded page, an old selection or an old query is dropped.
// ---------------------------------------------------------------------------

type Issue = { id: number; title: string; assignee: string | null };
type IssueDetail = { id: number; title: string; body: string };
type Comment = { author: string; text: string };
type Hit = { id: number; name: string };
type Item = { id: number; name: string; blurb: string };
type Settings = { name: string; theme: 'light' | 'dark'; density: 'comfortable' | 'compact' };

type Row = { id: number; text: string };
type Line = { key: string; text: string };
type HitRow = { id: number; text: string };
type VM = {
  page: string;
  tabIssues: string;
  listMsg: string;
  rows: Row[];
  rowCloses: boolean;
  rowError: string;
  selected: boolean;
  detailHead: string;
  detailBody: string;
  detailErrors: Line[];
  commentsMsg: string;
  comments: Line[];
  labelsMsg: string;
  labels: Line[];
  relatedShown: boolean;
  relatedMsg: string;
  related: HitRow[];
  relatedTitle: string;
  resultsMsg: string;
  resultsHead: string;
  hits: HitRow[];
  itemMsg: string;
  itemName: string;
  itemBlurb: string;
  itemRetry: boolean;
  loadMsg: string;
  loadRetry: boolean;
  loaded: boolean;
  savedLine: string;
  saveError: string;
  sName: string;
  sTheme: string;
  sDensity: string;
};

type Load<T> = { status: 'idle' | 'loading' | 'ok' | 'error'; data: T; error: string; req: number };
type IssueOp = {
  seq: number;
  kind: 'assign' | 'rename' | 'close';
  id: number;
  value: string;
  done: boolean;
  doneAt: number;
};
type Post = { seq: number; author: string; text: string; done: boolean };
type LabelOp = { seq: number; kind: 'add' | 'remove'; label: string; done: boolean };
type DetailErrors = { assign: string; rename: string; close: string; post: string; label: string };

const message = (e: unknown): string =>
  e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e);

const load = <T>(data: T): Load<T> => ({ status: 'idle', data, error: '', req: 0 });

// A counter shared by every request and op, so their order can be compared.
let tick = 0;
const next = () => ++tick;

// The page generation: bumped whenever a page opens, which discards the old one.
let gen = 0;

let page: 'issues' | 'help' | 'settings' = 'issues';
let openCount: number | null = null;

// ---- issues page ----------------------------------------------------------
let filter: 'open' | 'closed' = 'open';
let list = load<Issue[]>([]);
let ops: IssueOp[] = [];
let rowError = '';

let sel: number | null = null;
let selEpoch = 0;
let detail = load<IssueDetail | null>(null);
let errors: DetailErrors = { assign: '', rename: '', close: '', post: '', label: '' };
let comments = load<Comment[]>([]);
let posts: Post[] = [];
let labels = load<string[]>([]);
let labelOps: LabelOp[] = [];
let related = load<Hit[]>([]);
let relatedTitle = '';

// ---- help page --------------------------------------------------------------
let query = '';
let results: { status: 'idle' | 'short' | 'loading' | 'ok' | 'error'; req: number; error: string } = {
  status: 'idle',
  req: 0,
  error: '',
};
let shown: { q: string; hits: Hit[] } | null = null; // the results on screen
let hitSel: number | null = null;
let item = load<Item | null>(null);

// ---- settings page -----------------------------------------------------------
let settings = load<Settings | null>(null);
let saved: Settings | null = null; // what the server last confirmed
let savedAt = 0;
let saving: { seq: number; s: Settings } | null = null; // the latest save in flight
let saveError = '';

// ---------------------------------------------------------------------------
// Stream to Contract
// ---------------------------------------------------------------------------
const subscribers = new Set<ReadableStreamDefaultController<VM>>();
let started = false;

function emit() {
  if (page === 'issues' && filter === 'open' && list.status === 'ok') openCount = visibleRows().length;
  const vm = view();
  for (const c of [...subscribers]) {
    try {
      c.enqueue(vm);
    } catch {
      subscribers.delete(c);
    }
  }
}

// The page reads this as a stream of view models: the web host keeps the
// reader live and commits each snapshot as the resource's new answer.
export function deskView(): VM {
  if (!started) {
    started = true;
    startIssues();
  }
  let mine: ReadableStreamDefaultController<VM> | null = null;
  const stream = new ReadableStream<VM>({
    start(c) {
      mine = c;
      subscribers.add(c);
      c.enqueue(view());
    },
    cancel() {
      if (mine) subscribers.delete(mine);
    },
  });
  return stream as unknown as VM;
}

// ---------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------
// An op applies to an answer unless it finished before that answer was asked for.
const appliesTo = (op: { done: boolean; doneAt: number }, req: number) => !op.done || op.doneAt > req;

function issueView(base: Issue, req: number): { title: string; assignee: string | null; closed: boolean } {
  let title = base.title;
  let assignee = base.assignee;
  let closed = false;
  for (const op of ops) {
    if (op.id !== base.id || !appliesTo(op, req)) continue;
    if (op.kind === 'assign') assignee = op.value;
    else if (op.kind === 'rename') title = op.value;
    else closed = true;
  }
  return { title, assignee, closed };
}

function visibleRows(): Row[] {
  if (list.status !== 'ok') return [];
  const rows: Row[] = [];
  for (const issue of list.data) {
    const v = issueView(issue, list.req);
    if (v.closed && filter === 'open') continue;
    rows.push({ id: issue.id, text: `#${issue.id} ${v.title} (${v.assignee ?? 'unassigned'})` });
  }
  return rows;
}

function startIssues() {
  filter = 'open';
  list = load<Issue[]>([]);
  ops = [];
  rowError = '';
  clearSelection();
  loadList();
}

function loadList() {
  const g = gen;
  const req = next();
  const f = filter;
  list = { status: 'loading', data: [], error: '', req };
  api.fetchIssues(f).then(
    rows => {
      if (g !== gen || list.req !== req) return;
      list = { status: 'ok', data: rows, error: '', req };
      emit();
    },
    e => {
      if (g !== gen || list.req !== req) return;
      list = { status: 'error', data: [], error: message(e), req };
      emit();
    },
  );
}

function clearSelection() {
  sel = null;
  selEpoch++;
  detail = load<IssueDetail | null>(null);
  errors = { assign: '', rename: '', close: '', post: '', label: '' };
  comments = load<Comment[]>([]);
  posts = [];
  labels = load<string[]>([]);
  labelOps = [];
  related = load<Hit[]>([]);
  relatedTitle = '';
}

function loadDetail() {
  if (sel === null) return;
  const g = gen;
  const id = sel;
  const epoch = selEpoch;
  const req = next();
  detail = { status: 'loading', data: null, error: '', req };
  related = load<Hit[]>([]);
  api.fetchIssue(id).then(
    d => {
      if (g !== gen || epoch !== selEpoch || detail.req !== req) return;
      detail = { status: 'ok', data: d, error: '', req };
      if (d) loadRelated(d.title);
      emit();
    },
    e => {
      if (g !== gen || epoch !== selEpoch || detail.req !== req) return;
      detail = { status: 'error', data: null, error: message(e), req };
      emit();
    },
  );
}

function loadRelated(title: string) {
  const g = gen;
  const epoch = selEpoch;
  const req = next();
  relatedTitle = title;
  related = { status: 'loading', data: [], error: '', req };
  api.search(title).then(
    hits => {
      if (g !== gen || epoch !== selEpoch || related.req !== req) return;
      related = { status: 'ok', data: hits, error: '', req };
      emit();
    },
    e => {
      if (g !== gen || epoch !== selEpoch || related.req !== req) return;
      related = { status: 'error', data: [], error: message(e), req };
      emit();
    },
  );
}

function loadComments(id: number) {
  const g = gen;
  const epoch = selEpoch;
  const req = next();
  comments = { status: 'loading', data: [], error: '', req };
  api.fetchComments(id).then(
    cs => {
      if (g !== gen || epoch !== selEpoch || comments.req !== req) return;
      comments = { status: 'ok', data: cs, error: '', req };
      emit();
    },
    e => {
      if (g !== gen || epoch !== selEpoch || comments.req !== req) return;
      comments = { status: 'error', data: [], error: message(e), req };
      emit();
    },
  );
}

function loadLabels(id: number) {
  const g = gen;
  const epoch = selEpoch;
  const req = next();
  labels = { status: 'loading', data: [], error: '', req };
  api.fetchLabels(id).then(
    ls => {
      if (g !== gen || epoch !== selEpoch || labels.req !== req) return;
      labels = { status: 'ok', data: ls, error: '', req };
      emit();
    },
    e => {
      if (g !== gen || epoch !== selEpoch || labels.req !== req) return;
      labels = { status: 'error', data: [], error: message(e), req };
      emit();
    },
  );
}

function shownLabels(): string[] {
  let out = [...labels.data];
  for (const op of labelOps) {
    if (op.kind === 'add') {
      if (!out.includes(op.label)) out.push(op.label);
    } else out = out.filter(l => l !== op.label);
  }
  return out;
}

// Starts an issue op: shows it at once, asks the server, and keeps or undoes it.
function issueOp(
  kind: IssueOp['kind'],
  id: number,
  value: string,
  call: () => Promise<unknown>,
  declined: (msg: string) => void,
) {
  const g = gen;
  const op: IssueOp = { seq: next(), kind, id, value, done: false, doneAt: 0 };
  ops = [...ops, op];
  call().then(
    () => {
      if (g !== gen) return;
      op.done = true;
      op.doneAt = next();
      emit();
    },
    e => {
      if (g !== gen) return;
      ops = ops.filter(o => o !== op);
      declined(message(e));
      emit();
    },
  );
}

function detailOp(kind: 'assign' | 'rename' | 'close', value: string, call: (id: number) => Promise<unknown>) {
  if (sel === null) return;
  const id = sel;
  const epoch = selEpoch;
  errors = { ...errors, [kind]: '' };
  issueOp(kind, id, value, () => call(id), msg => {
    if (epoch !== selEpoch) return;
    const text = kind === 'assign' ? msg : `${kind} error: ${msg}`;
    errors = { ...errors, [kind]: text };
  });
}

function rowOp(kind: 'assign' | 'close', id: number, value: string, call: () => Promise<unknown>) {
  rowError = '';
  issueOp(kind, id, value, call, msg => {
    rowError = `row error: ${msg}`;
  });
}

// ---------------------------------------------------------------------------
// Help
// ---------------------------------------------------------------------------
function startHelp() {
  query = '';
  results = { status: 'idle', req: next(), error: '' };
  shown = null;
  hitSel = null;
  item = load<Item | null>(null);
}

function setQuery(q: string) {
  query = q;
  const req = next();
  if (q.length === 0) {
    results = { status: 'idle', req, error: '' };
    shown = null;
    return;
  }
  if (q.length < 2) {
    results = { status: 'short', req, error: '' };
    shown = null;
    return;
  }
  const g = gen;
  results = { status: 'loading', req, error: '' };
  api.search(q).then(
    hits => {
      if (g !== gen || results.req !== req) return;
      results = { status: 'ok', req, error: '' };
      shown = { q, hits };
      emit();
    },
    e => {
      if (g !== gen || results.req !== req) return;
      results = { status: 'error', req, error: message(e) };
      shown = null;
      emit();
    },
  );
}

function loadItem() {
  if (hitSel === null) return;
  const g = gen;
  const id = hitSel;
  const req = next();
  item = { status: 'loading', data: null, error: '', req };
  api.fetchItem(id).then(
    it => {
      if (g !== gen || item.req !== req) return;
      item = { status: 'ok', data: it, error: '', req };
      emit();
    },
    e => {
      if (g !== gen || item.req !== req) return;
      item = { status: 'error', data: null, error: message(e), req };
      emit();
    },
  );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
function startSettings() {
  settings = load<Settings | null>(null);
  saved = null;
  savedAt = 0;
  saving = null;
  saveError = '';
  loadSettings();
}

function loadSettings() {
  const g = gen;
  const req = next();
  settings = { status: 'loading', data: settings.data, error: '', req };
  api.loadSettings().then(
    s => {
      if (g !== gen || settings.req !== req) return;
      settings = { status: 'ok', data: s, error: '', req };
      if (savedAt < req) {
        saved = s;
        savedAt = req;
      }
      emit();
    },
    e => {
      if (g !== gen || settings.req !== req) return;
      settings = { status: 'error', data: settings.data, error: message(e), req };
      emit();
    },
  );
}

const settingsLine = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`;

// ---------------------------------------------------------------------------
// The view model
// ---------------------------------------------------------------------------
function view(): VM {
  const vm: VM = {
    page,
    tabIssues: openCount === null ? 'Issues' : `Issues (${openCount})`,
    listMsg: '',
    rows: [],
    rowCloses: false,
    rowError: '',
    selected: false,
    detailHead: '',
    detailBody: '',
    detailErrors: [],
    commentsMsg: '',
    comments: [],
    labelsMsg: '',
    labels: [],
    relatedShown: false,
    relatedMsg: '',
    related: [],
    relatedTitle: '',
    resultsMsg: '',
    resultsHead: '',
    hits: [],
    itemMsg: '',
    itemName: '',
    itemBlurb: '',
    itemRetry: false,
    loadMsg: '',
    loadRetry: false,
    loaded: false,
    savedLine: '',
    saveError: '',
    sName: '',
    sTheme: '',
    sDensity: '',
  };

  if (page === 'issues') {
    if (list.status === 'loading') vm.listMsg = `loading ${filter} issues`;
    else if (list.status === 'error') vm.listMsg = `list error: ${list.error}`;
    vm.rows = visibleRows();
    vm.rowCloses = filter === 'open';
    vm.rowError = rowError;

    if (sel !== null) {
      vm.selected = true;
      if (detail.status === 'loading' || detail.status === 'idle') vm.detailHead = `loading #${sel}`;
      else if (detail.status === 'error') vm.detailHead = `detail error: ${detail.error}`;
      else if (detail.data === null) vm.detailHead = `detail error: issue #${sel} not found`;
      else {
        const d = detail.data;
        const v = issueView({ id: d.id, title: d.title, assignee: null }, detail.req);
        vm.detailHead = `#${d.id} ${v.title}`;
        vm.detailBody = d.body;
        vm.relatedShown = true;
        if (related.status === 'ok') {
          vm.related = related.data.slice(0, 3).map(h => ({ id: h.id, text: h.name }));
          if (vm.related.length === 0) vm.relatedMsg = 'no related help';
        } else if (related.status === 'error') vm.relatedMsg = `related help failed: ${related.error}`;
        else vm.relatedMsg = 'finding related help';
        vm.relatedTitle = relatedTitle;
      }
      for (const key of ['assign', 'rename', 'close', 'post', 'label'] as const) {
        if (errors[key]) vm.detailErrors.push({ key, text: errors[key] });
      }

      if (comments.status === 'ok') {
        vm.comments = comments.data.map((c, i) => ({ key: `c${i}`, text: `${c.author}: ${c.text}` }));
      } else if (comments.status === 'error') vm.commentsMsg = `comments error: ${comments.error}`;
      else vm.commentsMsg = 'loading comments';
      for (const p of posts) {
        vm.comments.push({ key: `p${p.seq}`, text: `${p.author}: ${p.text}${p.done ? '' : ' (sending…)'}` });
      }

      if (labels.status === 'error') vm.labelsMsg = `labels error: ${labels.error}`;
      else if (labels.status !== 'ok') vm.labelsMsg = 'loading labels';
      vm.labels = shownLabels().map(l => ({ key: l, text: l }));
    }
  } else if (page === 'help') {
    if (results.status === 'short') vm.resultsMsg = `too short: ${query}`;
    else if (results.status === 'loading') vm.resultsMsg = 'searching…';
    else if (results.status === 'error') vm.resultsMsg = `search failed: ${results.error}`;
    if (shown && (results.status === 'ok' || results.status === 'loading')) {
      vm.resultsHead = `${shown.hits.length} results for ${shown.q}`;
      vm.hits = shown.hits.map(h => ({ id: h.id, text: h.id === hitSel ? `> ${h.name}` : h.name }));
    }
    if (hitSel === null) vm.itemMsg = 'pick a result';
    else if (item.status === 'error') {
      vm.itemMsg = `failed: ${item.error}`;
      vm.itemRetry = true;
    } else if (item.status !== 'ok') vm.itemMsg = 'loading…';
    else if (item.data === null) vm.itemMsg = `item ${hitSel} not found`;
    else {
      vm.itemName = item.data.name;
      vm.itemBlurb = item.data.blurb;
    }
  } else {
    if (settings.status === 'error') {
      vm.loadMsg = `Could not load settings: ${settings.error}`;
      vm.loadRetry = true;
    } else if (settings.status !== 'ok') vm.loadMsg = 'Loading settings…';
    if (saved !== null) {
      vm.loaded = true;
      vm.savedLine = saving ? `${settingsLine(saving.s)} (saving…)` : settingsLine(saved);
      vm.saveError = saveError;
      const d = settings.data ?? saved;
      vm.sName = d.name;
      vm.sTheme = d.theme;
      vm.sDensity = d.density;
    }
  }
  return vm;
}

// ---------------------------------------------------------------------------
// Events from Contract. Each answers at once; the stream carries the change.
// ---------------------------------------------------------------------------
export function doTab(p: string): boolean {
  if (p !== 'issues' && p !== 'help' && p !== 'settings') return false;
  if (p === page) return true;
  gen++;
  page = p;
  if (p === 'issues') startIssues();
  else if (p === 'help') startHelp();
  else startSettings();
  emit();
  return true;
}

export function doFilter(f: string): boolean {
  if (page !== 'issues' || (f !== 'open' && f !== 'closed')) return false;
  if (f === filter) return true;
  filter = f;
  loadList();
  emit();
  return true;
}

export function doSelect(id: number): boolean {
  if (page !== 'issues') return false;
  clearSelection();
  sel = id;
  loadDetail();
  loadComments(id);
  loadLabels(id);
  emit();
  return true;
}

export function doRetry(): boolean {
  if (page !== 'issues' || sel === null) return false;
  loadDetail();
  emit();
  return true;
}

export function doAssign(user: string): boolean {
  if (page !== 'issues' || sel === null) return false;
  detailOp('assign', user, id => api.assign(id, user));
  emit();
  return true;
}

export function doRename(title: string): boolean {
  const t = title.trim();
  if (page !== 'issues' || sel === null || t === '') return false;
  detailOp('rename', t, id => api.renameIssue(id, t));
  emit();
  return true;
}

export function doClose(): boolean {
  if (page !== 'issues' || sel === null) return false;
  detailOp('close', '', id => api.closeIssue(id));
  emit();
  return true;
}

export function doRowAssign(id: number, user: string): boolean {
  if (page !== 'issues') return false;
  rowOp('assign', id, user, () => api.assign(id, user));
  emit();
  return true;
}

export function doRowClose(id: number): boolean {
  if (page !== 'issues') return false;
  rowOp('close', id, '', () => api.closeIssue(id));
  emit();
  return true;
}

export function doPost(user: string, text: string): boolean {
  const t = text.trim();
  if (page !== 'issues' || sel === null || t === '') return false;
  const g = gen;
  const id = sel;
  const epoch = selEpoch;
  errors = { ...errors, post: '' };
  const post: Post = { seq: next(), author: user, text: t, done: false };
  posts = [...posts, post];
  api.addComment(id, user, t).then(
    c => {
      if (g !== gen || epoch !== selEpoch) return;
      posts = posts.map(p => (p === post ? { ...p, author: c.author, text: c.text, done: true } : p));
      emit();
    },
    e => {
      if (g !== gen || epoch !== selEpoch) return;
      posts = posts.filter(p => p !== post);
      errors = { ...errors, post: `post error: ${message(e)}` };
      emit();
    },
  );
  emit();
  return true;
}

function labelOp(kind: 'add' | 'remove', label: string) {
  if (sel === null) return;
  const g = gen;
  const id = sel;
  const epoch = selEpoch;
  errors = { ...errors, label: '' };
  const op: LabelOp = { seq: next(), kind, label, done: false };
  labelOps = [...labelOps, op];
  const call = kind === 'add' ? api.addLabel(id, label) : api.removeLabel(id, label);
  call.then(
    after => {
      if (g !== gen || epoch !== selEpoch) return;
      op.done = true;
      // Once nothing is in flight, the server's answer is the truth.
      if (labelOps.every(o => o.done) && labels.status === 'ok') {
        labels = { ...labels, data: after };
        labelOps = [];
      }
      emit();
    },
    e => {
      if (g !== gen || epoch !== selEpoch) return;
      labelOps = labelOps.filter(o => o !== op);
      errors = { ...errors, label: `label error: ${message(e)}` };
      emit();
    },
  );
}

export function doAddLabel(label: string): boolean {
  const l = label.trim();
  if (page !== 'issues' || sel === null || l === '') return false;
  if (shownLabels().includes(l)) return false;
  labelOp('add', l);
  emit();
  return true;
}

export function doRemoveLabel(label: string): boolean {
  if (page !== 'issues' || sel === null) return false;
  if (!shownLabels().includes(label)) return false;
  labelOp('remove', label);
  emit();
  return true;
}

export function doRelated(id: number): boolean {
  if (page !== 'issues' || related.status !== 'ok') return false;
  const title = relatedTitle;
  const hits = related.data;
  gen++;
  page = 'help';
  startHelp();
  if (title.length >= 2) {
    query = title;
    results = { status: 'ok', req: next(), error: '' };
    shown = { q: title, hits };
  } else {
    setQuery(title);
  }
  hitSel = id;
  loadItem();
  emit();
  return true;
}

export function doQuery(q: string): boolean {
  if (page !== 'help') return false;
  setQuery(q);
  emit();
  return true;
}

export function doHit(id: number): boolean {
  if (page !== 'help') return false;
  hitSel = id;
  loadItem();
  emit();
  return true;
}

export function doRetryItem(): boolean {
  if (page !== 'help' || hitSel === null) return false;
  loadItem();
  emit();
  return true;
}

export function doRetryLoad(): boolean {
  if (page !== 'settings') return false;
  loadSettings();
  emit();
  return true;
}

export function doSave(name: string, theme: string, density: string): boolean {
  if (page !== 'settings' || saved === null) return false;
  if (name.trim() === '' || name.length > 20) return false;
  if ((theme !== 'light' && theme !== 'dark') || (density !== 'comfortable' && density !== 'compact')) return false;
  const s: Settings = { name, theme, density };
  const g = gen;
  const seq = next();
  saving = { seq, s };
  saveError = '';
  api.saveSettings(s).then(
    answer => {
      if (g !== gen) return;
      if (seq > savedAt) {
        saved = answer;
        savedAt = seq;
      }
      if (saving && saving.seq === seq) saving = null;
      emit();
    },
    e => {
      if (g !== gen) return;
      if (saving && saving.seq === seq) {
        saving = null;
        saveError = `Save failed: ${message(e)}`;
      }
      emit();
    },
  );
  emit();
  return true;
}
