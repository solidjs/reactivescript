import * as api from './src/api.js';

// The app's state lives here, in one module the page shares. Each page has a store that a
// generation number names: opening a page in Contract bumps its generation, which starts a
// fresh store (the old one is discarded, and its late replies change nothing on screen).
// Contract reads each store as a stream of view records, and sends commands that return at
// once; the server's replies update the store, which sends the next view record.

type Issue = { id: number; title: string; assignee: string | null };
type IssueDetail = { id: number; title: string; body: string };
type Hit = { id: number; name: string };
type Item = { id: number; name: string; blurb: string };
type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';
type Settings = { name: string; theme: Theme; density: Density };

let clock = 0;
const tick = () => ++clock;

function messageOf(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) {
    const m = (e as { message: unknown }).message;
    if (typeof m === 'string' && m !== '') return m;
  }
  if (typeof e === 'string' && e !== '') return e;
  return 'something went wrong';
}

// ---------------------------------------------------------------------------------------------
// A tiny observable: listeners hear about a change once per microtask.

class Hub {
  private listeners = new Set<() => void>();
  private scheduled = false;
  subscribe(l: () => void): () => void {
    this.listeners.add(l);
    return () => { this.listeners.delete(l); };
  }
  changed(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      for (const l of [...this.listeners]) {
        try { l(); } catch { /* a closed stream */ }
      }
    });
  }
}

function streamOf<T>(hub: Hub, snapshot: () => T): ReadableStream<T> {
  let unsubscribe = () => {};
  return new ReadableStream<T>({
    start(controller) {
      controller.enqueue(snapshot());
      unsubscribe = hub.subscribe(() => {
        try { controller.enqueue(snapshot()); } catch { unsubscribe(); }
      });
    },
    cancel() { unsubscribe(); },
  });
}

type Load<T> = { status: 'loading' | 'ok' | 'error'; value: T; error: string; tok: number; at: number };

function loading<T>(value: T, tok: number): Load<T> {
  return { status: 'loading', value, error: '', tok, at: tok };
}

// ---------------------------------------------------------------------------------------------
// Issues

type OpState = 'pending' | 'accepted';
type Origin = 'detail' | 'row';

type AssignOp = { seq: number; id: number; user: string; state: OpState; at: number };
type RenameOp = { seq: number; id: number; title: string; state: OpState; at: number };
type CloseOp = { seq: number; id: number; state: OpState; at: number };
type PostOp = { seq: number; issue: number; author: string; text: string; state: OpState; at: number };
type LabelOp = {
  seq: number; issue: number; kind: 'add' | 'remove'; label: string;
  state: OpState; at: number; answer: string[];
};

const issuesHub = new Hub();

class IssuesStore {
  gen: number;
  filter: 'open' | 'closed' = 'open';
  list: Load<Issue[]> = loading([], 0);
  // The last answer for the open issues, and when it was asked: the open-issue count.
  openBase: Issue[] | null = null;
  openAt = 0;

  assigns: AssignOp[] = [];
  renames: RenameOp[] = [];
  closes: CloseOp[] = [];
  posts: PostOp[] = [];
  labelOps: LabelOp[] = [];

  rowError = '';

  selected = 0;
  selSeq = 0;
  detail: Load<IssueDetail | null> = loading(null, 0);
  comments: Load<{ author: string; text: string }[]> = loading([], 0);
  labels: Load<string[]> = loading([], 0);
  related: Load<Hit[]> = loading([], 0);
  relatedQuery = '';
  relatedAsked = false;

  assignError = '';
  renameError = '';
  closeError = '';
  postError = '';
  labelError = '';

  constructor(gen: number) {
    this.gen = gen;
    this.loadList();
  }

  live(): boolean { return issues === this; }

  changed(): void {
    if (countOwner === this) recount();
    if (this.live()) issuesHub.changed();
  }

  loadList(): void {
    const tok = tick();
    const filter = this.filter;
    this.list = loading([], tok);
    api.fetchIssues(filter).then(
      rows => {
        if (this.list.tok !== tok) return;
        const value = Array.isArray(rows) ? rows : [];
        this.list = { status: 'ok', value, error: '', tok, at: tok };
        if (filter === 'open') {
          this.openBase = value;
          this.openAt = tok;
          if (this.live() || countOwner === this || countOwner === null) countOwner = this;
        }
        this.changed();
      },
      e => {
        if (this.list.tok !== tok) return;
        this.list = { status: 'error', value: [], error: messageOf(e), tok, at: tok };
        this.changed();
      },
    );
  }

  setFilter(f: 'open' | 'closed'): void {
    if (f === this.filter) return;
    this.filter = f;
    this.loadList();
    this.changed();
  }

  // An op counts while it is in flight, and once accepted it still counts for an answer asked
  // before it was accepted (that answer may not know about it yet).
  counts(op: { state: OpState; at: number }, askedAt: number): boolean {
    return op.state === 'pending' || op.at > askedAt;
  }

  shape(rows: Issue[], askedAt: number, open: boolean): Issue[] {
    let out = rows;
    if (open) {
      const closing = new Set(this.closes.filter(o => this.counts(o, askedAt)).map(o => o.id));
      out = out.filter(r => !closing.has(r.id));
    }
    return out.map(r => ({
      id: r.id,
      title: this.titleOf(r.id, r.title, askedAt),
      assignee: this.assigneeOf(r.id, r.assignee, askedAt),
    }));
  }

  titleOf(id: number, title: string, askedAt: number): string {
    let t = title;
    for (const o of this.renames) if (o.id === id && this.counts(o, askedAt)) t = o.title;
    return t;
  }

  assigneeOf(id: number, assignee: string | null, askedAt: number): string | null {
    let a = assignee;
    for (const o of this.assigns) if (o.id === id && this.counts(o, askedAt)) a = o.user;
    return a;
  }

  openCount(): number | null {
    if (this.openBase === null) return null;
    return this.shape(this.openBase, this.openAt, true).length;
  }

  // --- selection

  select(id: number): void {
    if (id === this.selected) return;
    this.selected = id;
    this.selSeq = tick();
    this.relatedAsked = false;
    this.related = loading([], 0);
    this.relatedQuery = '';
    this.assignError = '';
    this.renameError = '';
    this.closeError = '';
    this.postError = '';
    this.labelError = '';
    this.loadDetail();
    this.loadComments();
    this.loadLabels();
    this.changed();
  }

  loadDetail(): void {
    const id = this.selected;
    const tok = tick();
    this.detail = loading(null, tok);
    api.fetchIssue(id).then(
      d => {
        if (this.detail.tok !== tok) return;
        this.detail = { status: 'ok', value: d ?? null, error: '', tok, at: tok };
        // A retry that answers the same title keeps the related help it already found.
        if (d && (!this.relatedAsked || this.relatedQuery !== d.title || this.related.status === 'error')) {
          this.loadRelated(d.title);
        }
        this.changed();
      },
      e => {
        if (this.detail.tok !== tok) return;
        this.detail = { status: 'error', value: null, error: messageOf(e), tok, at: tok };
        this.changed();
      },
    );
  }

  retry(id: number): void {
    if (id !== this.selected || id === 0) return;
    this.loadDetail();
    this.changed();
  }

  loadRelated(title: string): void {
    const tok = tick();
    this.relatedAsked = true;
    this.relatedQuery = title;
    this.related = loading([], tok);
    api.search(title).then(
      hits => {
        if (this.related.tok !== tok) return;
        this.related = { status: 'ok', value: Array.isArray(hits) ? hits : [], error: '', tok, at: tok };
        this.changed();
      },
      e => {
        if (this.related.tok !== tok) return;
        this.related = { status: 'error', value: [], error: messageOf(e), tok, at: tok };
        this.changed();
      },
    );
  }

  loadComments(): void {
    const id = this.selected;
    const tok = tick();
    this.comments = loading([], tok);
    api.fetchComments(id).then(
      cs => {
        if (this.comments.tok !== tok) return;
        this.comments = { status: 'ok', value: Array.isArray(cs) ? cs : [], error: '', tok, at: tok };
        this.changed();
      },
      e => {
        if (this.comments.tok !== tok) return;
        this.comments = { status: 'error', value: [], error: messageOf(e), tok, at: tok };
        this.changed();
      },
    );
  }

  loadLabels(): void {
    const id = this.selected;
    const tok = tick();
    this.labels = loading([], tok);
    api.fetchLabels(id).then(
      ls => {
        if (this.labels.tok !== tok) return;
        this.labels = { status: 'ok', value: Array.isArray(ls) ? ls : [], error: '', tok, at: tok };
        this.changed();
      },
      e => {
        if (this.labels.tok !== tok) return;
        this.labels = { status: 'error', value: [], error: messageOf(e), tok, at: tok };
        this.changed();
      },
    );
  }

  // --- writes

  assign(id: number, user: string, origin: Origin): void {
    const op: AssignOp = { seq: tick(), id, user, state: 'pending', at: 0 };
    const selSeq = this.selSeq;
    this.assigns.push(op);
    if (origin === 'detail') this.assignError = ''; else this.rowError = '';
    api.assign(id, user).then(
      r => {
        op.state = 'accepted';
        op.at = tick();
        if (r && typeof r.assignee === 'string') op.user = r.assignee;
        this.changed();
      },
      e => {
        this.assigns = this.assigns.filter(o => o !== op);
        if (origin === 'row') this.rowError = `row error: ${messageOf(e)}`;
        else if (this.selSeq === selSeq) this.assignError = messageOf(e);
        this.changed();
      },
    );
    this.changed();
  }

  rename(id: number, title: string): void {
    const op: RenameOp = { seq: tick(), id, title, state: 'pending', at: 0 };
    const selSeq = this.selSeq;
    this.renames.push(op);
    this.renameError = '';
    api.renameIssue(id, title).then(
      r => {
        op.state = 'accepted';
        op.at = tick();
        if (r && typeof r.title === 'string') op.title = r.title;
        this.changed();
      },
      e => {
        this.renames = this.renames.filter(o => o !== op);
        if (this.selSeq === selSeq) this.renameError = `rename error: ${messageOf(e)}`;
        this.changed();
      },
    );
    this.changed();
  }

  close(id: number, origin: Origin): void {
    const op: CloseOp = { seq: tick(), id, state: 'pending', at: 0 };
    const selSeq = this.selSeq;
    this.closes.push(op);
    if (origin === 'detail') this.closeError = ''; else this.rowError = '';
    api.closeIssue(id).then(
      () => {
        op.state = 'accepted';
        op.at = tick();
        this.changed();
      },
      e => {
        this.closes = this.closes.filter(o => o !== op);
        if (origin === 'row') this.rowError = `row error: ${messageOf(e)}`;
        else if (this.selSeq === selSeq) this.closeError = `close error: ${messageOf(e)}`;
        this.changed();
      },
    );
    this.changed();
  }

  post(id: number, author: string, text: string): void {
    const op: PostOp = { seq: tick(), issue: id, author, text, state: 'pending', at: 0 };
    const selSeq = this.selSeq;
    this.posts.push(op);
    this.postError = '';
    api.addComment(id, author, text).then(
      c => {
        op.state = 'accepted';
        op.at = tick();
        if (c && typeof c.author === 'string' && typeof c.text === 'string') {
          op.author = c.author;
          op.text = c.text;
        }
        this.changed();
      },
      e => {
        this.posts = this.posts.filter(o => o !== op);
        if (this.selSeq === selSeq) this.postError = `post error: ${messageOf(e)}`;
        this.changed();
      },
    );
    this.changed();
  }

  shownLabels(issue: number): string[] {
    let base = this.labels.value;
    let after = 0;
    const askedAt = this.labels.at;
    // The latest accepted change answered the labels after it: start from that answer.
    for (const o of this.labelOps) {
      if (o.issue === issue && o.state === 'accepted' && o.at > askedAt && o.seq > after) {
        base = o.answer;
        after = o.seq;
      }
    }
    let out = [...base];
    for (const o of this.labelOps) {
      if (o.issue !== issue || o.state !== 'pending' || o.seq < after) continue;
      if (o.kind === 'add') { if (!out.includes(o.label)) out.push(o.label); }
      else out = out.filter(l => l !== o.label);
    }
    return out;
  }

  changeLabel(id: number, kind: 'add' | 'remove', label: string): void {
    if (id !== this.selected || label === '') return;
    const shown = this.shownLabels(id);
    if (kind === 'add' && shown.includes(label)) return;
    if (kind === 'remove' && !shown.includes(label)) return;
    const op: LabelOp = { seq: tick(), issue: id, kind, label, state: 'pending', at: 0, answer: [] };
    const selSeq = this.selSeq;
    this.labelOps.push(op);
    this.labelError = '';
    const call = kind === 'add' ? api.addLabel(id, label) : api.removeLabel(id, label);
    call.then(
      ls => {
        op.state = 'accepted';
        op.at = tick();
        op.answer = Array.isArray(ls) ? ls : [];
        this.changed();
      },
      e => {
        this.labelOps = this.labelOps.filter(o => o !== op);
        if (this.selSeq === selSeq) this.labelError = `label error: ${messageOf(e)}`;
        this.changed();
      },
    );
    this.changed();
  }

  // --- the view record

  view() {
    const list = this.list;
    const open = this.filter === 'open';
    let listText = '';
    let rows: { id: number; text: string }[] = [];
    if (list.status === 'loading') listText = `loading ${this.filter} issues`;
    else if (list.status === 'error') listText = `list error: ${list.error}`;
    else {
      rows = this.shape(list.value, list.at, open).map(r => ({
        id: r.id,
        text: `#${r.id} ${r.title} (${r.assignee ?? 'unassigned'})`,
      }));
    }

    const id = this.selected;
    let detailText = '';
    let heading = '';
    let body = '';
    let loaded = false;
    if (id === 0) detailText = 'select an issue';
    else if (this.detail.status === 'loading') detailText = `loading #${id}`;
    else if (this.detail.status === 'error') detailText = `detail error: ${this.detail.error}`;
    else if (this.detail.value === null) detailText = `detail error: issue #${id} not found`;
    else {
      loaded = true;
      heading = `#${id} ${this.titleOf(id, this.detail.value.title, this.detail.at)}`;
      body = this.detail.value.body;
    }

    let commentsText = '';
    const comments: { id: number; text: string }[] = [];
    if (id !== 0) {
      if (this.comments.status === 'loading') commentsText = 'loading comments';
      else if (this.comments.status === 'error') commentsText = `comments error: ${this.comments.error}`;
      else this.comments.value.forEach((c, i) => comments.push({ id: -1 - i, text: `${c.author}: ${c.text}` }));
      for (const p of this.posts) {
        if (p.issue !== id) continue;
        if (p.state === 'pending') comments.push({ id: p.seq, text: `${p.author}: ${p.text} (sending…)` });
        else if (p.at > this.comments.at) comments.push({ id: p.seq, text: `${p.author}: ${p.text}` });
      }
    }

    let labelsText = '';
    let labels: string[] = [];
    if (id !== 0) {
      if (this.labels.status === 'loading') labelsText = 'loading labels';
      else if (this.labels.status === 'error') labelsText = `labels error: ${this.labels.error}`;
      labels = this.shownLabels(id);
    }

    let relatedText = '';
    let related: Hit[] = [];
    if (loaded && this.relatedAsked) {
      if (this.related.status === 'loading') relatedText = 'finding related help';
      else if (this.related.status === 'error') relatedText = `related help failed: ${this.related.error}`;
      else if (this.related.value.length === 0) relatedText = 'no related help';
      else related = this.related.value.slice(0, 3).map(h => ({ id: h.id, name: h.name }));
    }

    return {
      gen: this.gen,
      listText,
      rows,
      openList: open,
      rowError: this.rowError,
      selected: id,
      detailText,
      heading,
      body,
      loaded,
      assignError: this.assignError,
      renameError: this.renameError,
      closeError: this.closeError,
      postError: this.postError,
      labelError: this.labelError,
      commentsText,
      comments,
      labelsText,
      labels: labels.map(name => ({ name })),
      relatedText,
      related,
      relatedQuery: this.relatedQuery,
    };
  }
}

let issues: IssuesStore | null = null;
let countOwner: IssuesStore | null = null;
let count: number | null = null;
const countHub = new Hub();

function recount(): void {
  if (!countOwner) return;
  const n = countOwner.openCount();
  if (n === null || n === count) return;
  count = n;
  countHub.changed();
}

// The page's store for a generation: a newer generation starts a fresh store, and a command
// from a discarded page finds none.
function issuesFor(gen: number): IssuesStore | null {
  if (issues && issues.gen === gen) return issues;
  if (issues && issues.gen > gen) return null;
  issues = new IssuesStore(gen);
  return issues;
}

// Each view export answers a stream of view records; its type is the record Contract reads.
type IssuesView = ReturnType<IssuesStore['view']>;
type CountView = { known: boolean; count: number };

export function issuesView(gen: number): IssuesView {
  const store = issuesFor(gen) ?? issues!;
  return streamOf(issuesHub, () => store.view()) as unknown as IssuesView;
}

export function openCount(): CountView {
  return streamOf<CountView>(countHub, () => ({ known: count !== null, count: count ?? 0 })) as unknown as CountView;
}

export function setFilter(gen: number, filter: string): boolean {
  issuesFor(gen)?.setFilter(filter === 'closed' ? 'closed' : 'open');
  return true;
}

export function selectIssue(gen: number, id: number): boolean {
  issuesFor(gen)?.select(id);
  return true;
}

export function retryIssue(gen: number, id: number): boolean {
  issuesFor(gen)?.retry(id);
  return true;
}

export function assignIssue(gen: number, id: number, user: string): boolean {
  issuesFor(gen)?.assign(id, user, 'detail');
  return true;
}

export function rowAssign(gen: number, id: number, user: string): boolean {
  issuesFor(gen)?.assign(id, user, 'row');
  return true;
}

export function renameTo(gen: number, id: number, title: string): boolean {
  issuesFor(gen)?.rename(id, title);
  return true;
}

export function closeSelected(gen: number, id: number): boolean {
  issuesFor(gen)?.close(id, 'detail');
  return true;
}

export function rowClose(gen: number, id: number): boolean {
  issuesFor(gen)?.close(id, 'row');
  return true;
}

export function postComment(gen: number, id: number, author: string, text: string): boolean {
  issuesFor(gen)?.post(id, author, text);
  return true;
}

export function addIssueLabel(gen: number, id: number, label: string): boolean {
  issuesFor(gen)?.changeLabel(id, 'add', label);
  return true;
}

export function removeIssueLabel(gen: number, id: number, label: string): boolean {
  issuesFor(gen)?.changeLabel(id, 'remove', label);
  return true;
}

// ---------------------------------------------------------------------------------------------
// Help

const helpHub = new Hub();

class HelpStore {
  gen: number;
  query = '';
  searchTok = 0;
  searching = false;
  searchError = '';
  shown: { q: string; hits: Hit[] } | null = null;
  selected = 0;
  item: Load<Item | null> = loading(null, 0);

  constructor(gen: number, query: string, hit: number) {
    this.gen = gen;
    this.search(query);
    if (hit !== 0) this.pick(hit);
  }

  changed(): void { if (help === this) helpHub.changed(); }

  setQuery(q: string): void {
    if (q === this.query) return;
    this.search(q);
  }

  search(q: string): void {
    this.query = q;
    const tok = tick();
    this.searchTok = tok;
    this.searchError = '';
    if (q.length < 2) {
      this.searching = false;
      this.shown = null;
      this.changed();
      return;
    }
    this.searching = true;
    api.search(q).then(
      hits => {
        if (this.searchTok !== tok) return;
        this.searching = false;
        this.shown = { q, hits: Array.isArray(hits) ? hits : [] };
        this.changed();
      },
      e => {
        if (this.searchTok !== tok) return;
        this.searching = false;
        this.shown = null;
        this.searchError = messageOf(e);
        this.changed();
      },
    );
    this.changed();
  }

  pick(id: number): void {
    this.selected = id;
    this.loadItem();
  }

  loadItem(): void {
    const id = this.selected;
    if (id === 0) return;
    const tok = tick();
    this.item = loading(null, tok);
    api.fetchItem(id).then(
      it => {
        if (this.item.tok !== tok) return;
        this.item = { status: 'ok', value: it ?? null, error: '', tok, at: tok };
        this.changed();
      },
      e => {
        if (this.item.tok !== tok) return;
        this.item = { status: 'error', value: null, error: messageOf(e), tok, at: tok };
        this.changed();
      },
    );
    this.changed();
  }

  view() {
    const q = this.query;
    let resultsText = '';
    let header = '';
    let hits: { id: number; name: string }[] = [];
    if (q === '') resultsText = '';
    else if (q.length < 2) resultsText = `too short: ${q}`;
    else {
      if (this.searching) resultsText = 'searching…';
      else if (this.searchError !== '') resultsText = `search failed: ${this.searchError}`;
      if (this.shown) {
        header = `${this.shown.hits.length} results for ${this.shown.q}`;
        hits = this.shown.hits.map(h => ({ id: h.id, name: (h.id === this.selected ? '> ' : '') + h.name }));
      }
    }
    let itemText = '';
    let itemName = '';
    let itemBlurb = '';
    let retry = false;
    if (this.selected === 0) itemText = 'pick a result';
    else if (this.item.status === 'loading') itemText = 'loading…';
    else if (this.item.status === 'error') { itemText = `failed: ${this.item.error}`; retry = true; }
    else if (this.item.value === null) itemText = `item ${this.selected} not found`;
    else { itemName = this.item.value.name; itemBlurb = this.item.value.blurb; }
    return { gen: this.gen, resultsText, header, hits, itemText, itemName, itemBlurb, retry };
  }
}

let help: HelpStore | null = null;

function helpFor(gen: number, query = '', hit = 0): HelpStore | null {
  if (help && help.gen === gen) return help;
  if (help && help.gen > gen) return null;
  help = new HelpStore(gen, query, hit);
  return help;
}

type HelpView = ReturnType<HelpStore['view']>;

export function helpView(gen: number, query: string, hit: number): HelpView {
  const store = helpFor(gen, query, hit) ?? help!;
  return streamOf(helpHub, () => store.view()) as unknown as HelpView;
}

export function setQuery(gen: number, q: string): boolean {
  helpFor(gen)?.setQuery(q);
  return true;
}

export function pickHit(gen: number, id: number): boolean {
  helpFor(gen)?.pick(id);
  return true;
}

export function retryItem(gen: number): boolean {
  helpFor(gen)?.loadItem();
  return true;
}

// ---------------------------------------------------------------------------------------------
// Settings

const settingsHub = new Hub();

function cleanSettings(s: Settings | null | undefined): Settings {
  return {
    name: typeof s?.name === 'string' ? s.name : '',
    theme: s?.theme === 'dark' ? 'dark' : 'light',
    density: s?.density === 'compact' ? 'compact' : 'comfortable',
  };
}

class SettingsStore {
  gen: number;
  load: Load<Settings | null> = loading(null, 0);
  form: Settings | null = null;
  confirmed: Settings | null = null;
  confirmedSeq = 0;
  saves: { seq: number; values: Settings }[] = [];
  lastSave = 0;
  saveError = '';

  constructor(gen: number) {
    this.gen = gen;
    this.loadNow();
  }

  changed(): void { if (settings === this) settingsHub.changed(); }

  loadNow(): void {
    if (this.load.status === 'ok') return;
    const tok = tick();
    this.load = loading(null, tok);
    api.loadSettings().then(
      s => {
        if (this.load.tok !== tok) return;
        const v = cleanSettings(s);
        this.load = { status: 'ok', value: v, error: '', tok, at: tok };
        this.form = v;
        this.confirmed = v;
        this.changed();
      },
      e => {
        if (this.load.tok !== tok) return;
        this.load = { status: 'error', value: null, error: messageOf(e), tok, at: tok };
        this.changed();
      },
    );
    this.changed();
  }

  save(values: Settings): void {
    if (this.load.status !== 'ok') return;
    const seq = tick();
    this.lastSave = seq;
    this.saves.push({ seq, values });
    this.saveError = '';
    api.saveSettings({ ...values }).then(
      s => {
        this.saves = this.saves.filter(x => x.seq !== seq);
        if (seq > this.confirmedSeq) {
          this.confirmed = s ? cleanSettings(s) : values;
          this.confirmedSeq = seq;
        }
        this.changed();
      },
      e => {
        this.saves = this.saves.filter(x => x.seq !== seq);
        if (seq === this.lastSave) this.saveError = `Save failed: ${messageOf(e)}`;
        this.changed();
      },
    );
    this.changed();
  }

  view() {
    let loadText = '';
    let retry = false;
    if (this.load.status === 'loading') loadText = 'Loading settings…';
    else if (this.load.status === 'error') { loadText = `Could not load settings: ${this.load.error}`; retry = true; }
    const line = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`;
    let savedText = '';
    const latest = this.saves.length ? this.saves.reduce((a, b) => (b.seq > a.seq ? b : a)) : null;
    if (latest) savedText = `${line(latest.values)} (saving…)`;
    else if (this.confirmed) savedText = line(this.confirmed);
    const f: Settings = this.form ?? { name: '', theme: 'light', density: 'comfortable' };
    return {
      gen: this.gen,
      loadText,
      retry,
      ready: this.form !== null,
      savedText,
      saveError: this.saveError,
      name: f.name,
      theme: f.theme,
      density: f.density,
    };
  }
}

let settings: SettingsStore | null = null;

function settingsFor(gen: number): SettingsStore | null {
  if (settings && settings.gen === gen) return settings;
  if (settings && settings.gen > gen) return null;
  settings = new SettingsStore(gen);
  return settings;
}

type SettingsView = ReturnType<SettingsStore['view']>;

export function settingsView(gen: number): SettingsView {
  const store = settingsFor(gen) ?? settings!;
  return streamOf(settingsHub, () => store.view()) as unknown as SettingsView;
}

export function retryLoad(gen: number): boolean {
  settingsFor(gen)?.loadNow();
  return true;
}

export function saveDraft(gen: number, name: string, theme: string, density: string): boolean {
  settingsFor(gen)?.save({
    name,
    theme: theme === 'dark' ? 'dark' : 'light',
    density: density === 'compact' ? 'compact' : 'comfortable',
  });
  return true;
}
