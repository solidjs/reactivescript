// Trusted browser sources for the issue desk.
//
// Each page keeps its working state in a store that lives in this module. A
// page reads its store through one live resource (`issuesView`, `helpView`,
// `settingsView`): the export returns a ReadableStream that answers a fresh
// snapshot of the page every time the store changes. The page's actions reach
// the store through small commands sent as a parallel mutation; a command
// starts the work, updates the store at once (the optimistic part) and returns.
// The API's answers then settle the store, which answers a new snapshot.
//
// Every store belongs to one opening of its page (its `gen`). Opening the page
// again creates a new store, so late answers for an old opening are dropped.
import * as api from './src/api.js';

// ---------------------------------------------------------------------------
// Shapes shared with app.contract

export type Row = { id: number; text: string };
export type CommentRow = { key: string; text: string };
export type HitRow = { id: number; name: string; text: string };

export type IssuesVM = {
  gen: number;
  filter: string;
  listText: string;
  rows: Row[];
  closable: boolean;
  rowError: string;
  sel: number;
  detailText: string;
  hasIssue: boolean;
  heading: string;
  body: string;
  assignError: string;
  renameError: string;
  closeError: string;
  postError: string;
  labelError: string;
  commentsText: string;
  comments: CommentRow[];
  labelsText: string;
  labels: string[];
  relatedOn: boolean;
  relatedQuery: string;
  relatedText: string;
  related: HitRow[];
};

export type CountVM = { known: boolean; n: number };

export type HelpVM = {
  gen: number;
  resultsText: string;
  countText: string;
  hits: HitRow[];
  itemText: string;
  itemName: string;
  itemBlurb: string;
  itemRetry: boolean;
};

export type SettingsVM = {
  gen: number;
  loadState: string;
  loadText: string;
  name: string;
  theme: string;
  density: string;
  savedLine: string;
  saveError: string;
};

// ---------------------------------------------------------------------------
// Plumbing

const message = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : 'something went wrong';

/** Live snapshots of one store, for every reader that is open on it. */
class Hub<T> {
  private readers = new Set<ReadableStreamDefaultController<T>>();
  constructor(private render: () => T) {}

  stream(): ReadableStream<T> {
    let mine: ReadableStreamDefaultController<T> | null = null;
    return new ReadableStream<T>({
      start: c => {
        mine = c;
        this.readers.add(c);
        c.enqueue(this.render());
      },
      cancel: () => {
        if (mine) this.readers.delete(mine);
      },
    });
  }

  notify(): void {
    if (this.readers.size === 0) return;
    const snapshot = this.render();
    for (const c of [...this.readers]) {
      try {
        c.enqueue(snapshot);
      } catch {
        this.readers.delete(c);
      }
    }
  }
}

/**
 * A live view: the web host reads every snapshot the stream answers (an
 * ordinary read may answer a ReadableStream of replies). The signature check
 * knows only single answers, so the stream is typed as the snapshot it carries.
 */
function live<T>(stream: ReadableStream<T>): T {
  return stream as unknown as T;
}

/** The latest value of one kind of change per issue, with the order it started in. */
type Stamped<T> = { seq: number; v: T };

// ---------------------------------------------------------------------------
// The open-issue count on the issues tab. It outlives the issues page: the
// store that last loaded the open issues owns it until another one does.

const count = {
  known: false,
  n: 0,
  owner: null as IssuesStore | null,
};
const countHub = new Hub<CountVM>(() => ({ known: count.known, n: count.n }));

function setCount(from: IssuesStore, n: number, claim: boolean): void {
  if (claim) count.owner = from;
  else if (count.owner !== from) return;
  if (count.known && count.n === n) return;
  count.known = true;
  count.n = n;
  countHub.notify();
}

export function issueCount(): CountVM {
  return live(countHub.stream());
}

// ---------------------------------------------------------------------------
// The issues page

type Issue = { id: number; title: string; assignee: string | null };
type Filter = 'open' | 'closed';
type Kind = 'assign' | 'rename' | 'close' | 'post' | 'label';
type Hit = { id: number; name: string };

type Selection = {
  id: number;
  // the detail
  detailSeq: number;
  detailAt: number;
  detail: { state: 'loading' | 'ok' | 'missing' | 'error'; title: string; body: string; error: string };
  errors: Record<Kind, string>;
  // comments
  comments: { state: 'loading' | 'ok' | 'error'; at: number; items: { author: string; text: string }[]; error: string };
  posts: { seq: number; author: string; text: string; sent: boolean }[];
  // labels
  labels: { state: 'loading' | 'ok' | 'error'; error: string };
  labelBase: string[];
  labelBaseSeq: number;
  labelAdds: { seq: number; label: string }[];
  labelRemoves: Map<string, number>;
  // related help
  relatedSeq: number;
  related: { state: 'idle' | 'loading' | 'ok' | 'error'; q: string; hits: Hit[]; error: string };
};

class IssuesStore {
  dead = false;
  private clock = 0;
  private hub = new Hub<IssuesVM>(() => this.render());

  private filter: Filter = 'open';
  private listSeq = 0;
  private list = { state: 'loading' as 'loading' | 'ok' | 'error', at: 0, items: [] as Issue[], error: '' };

  // Changes the server accepted, and changes still in the air, per issue.
  // An accepted change overrides a list or detail asked for before it started.
  private doneAssignee = new Map<number, Stamped<string>>();
  private doneTitle = new Map<number, Stamped<string>>();
  private doneClose = new Map<number, number>();
  private wantAssignee = new Map<number, Stamped<string>>();
  private wantTitle = new Map<number, Stamped<string>>();
  private wantClose = new Map<number, Set<number>>();
  // The open issues as last loaded, for the count while the list shows something else.
  private openIds: number[] | null = null;

  private rowError = '';
  private sel: Selection | null = null;

  constructor(readonly gen: number) {
    this.loadList();
  }

  stream(): ReadableStream<IssuesVM> {
    return this.hub.stream();
  }

  retire(): void {
    this.dead = true;
  }

  selectedId(): number {
    return this.sel ? this.sel.id : 0;
  }

  private tick(): number {
    return ++this.clock;
  }

  private changed(): void {
    this.updateCount(false);
    if (!this.dead) this.hub.notify();
  }

  // --- the list

  private loadList(): void {
    const seq = ++this.listSeq;
    const filter = this.filter;
    this.list = { state: 'loading', at: this.tick(), items: [], error: '' };
    api.fetchIssues(filter).then(
      items => {
        if (this.dead || seq !== this.listSeq) return;
        this.list = { ...this.list, state: 'ok', items: Array.isArray(items) ? items : [] };
        if (filter === 'open') {
          this.openIds = this.list.items.map(i => i.id);
          this.updateCount(true);
        }
        this.changed();
      },
      e => {
        if (this.dead || seq !== this.listSeq) return;
        this.list = { ...this.list, state: 'error', error: message(e) };
        this.changed();
      },
    );
  }

  setFilter(f: Filter): void {
    if (f === this.filter) return;
    this.filter = f;
    this.loadList();
    this.changed();
  }

  private assigneeOf(i: Issue, at: number): string | null {
    let a = i.assignee;
    const done = this.doneAssignee.get(i.id);
    if (done && done.seq > at) a = done.v;
    const want = this.wantAssignee.get(i.id);
    if (want) a = want.v;
    return a;
  }

  private titleOf(id: number, title: string, at: number): string {
    let t = title;
    const done = this.doneTitle.get(id);
    if (done && done.seq > at) t = done.v;
    const want = this.wantTitle.get(id);
    if (want) t = want.v;
    return t;
  }

  private closing(id: number): boolean {
    return (this.wantClose.get(id)?.size ?? 0) > 0;
  }

  private visibleRows(): Issue[] {
    const { items, at } = this.list;
    const shown =
      this.filter === 'open'
        ? items.filter(i => {
            const done = this.doneClose.get(i.id);
            return !this.closing(i.id) && !(done !== undefined && done > at);
          })
        : items;
    return shown.map(i => ({ id: i.id, title: this.titleOf(i.id, i.title, at), assignee: this.assigneeOf(i, at) }));
  }

  private updateCount(claim: boolean): void {
    if (this.filter === 'open' && this.list.state === 'ok' && !this.dead) {
      setCount(this, this.visibleRows().length, claim);
    } else if (this.openIds) {
      setCount(this, this.openIds.filter(id => !this.closing(id) && !this.doneClose.has(id)).length, false);
    }
  }

  // --- the selection

  select(id: number): void {
    if (this.sel && this.sel.id === id) return;
    const sel: Selection = {
      id,
      detailSeq: 0,
      detailAt: 0,
      detail: { state: 'loading', title: '', body: '', error: '' },
      errors: { assign: '', rename: '', close: '', post: '', label: '' },
      comments: { state: 'loading', at: this.tick(), items: [], error: '' },
      posts: [],
      labels: { state: 'loading', error: '' },
      labelBase: [],
      labelBaseSeq: 0,
      labelAdds: [],
      labelRemoves: new Map(),
      relatedSeq: 0,
      related: { state: 'idle', q: '', hits: [], error: '' },
    };
    this.sel = sel;
    this.loadDetail(sel);
    this.loadComments(sel);
    this.loadLabels(sel);
    this.changed();
  }

  private live(sel: Selection): boolean {
    return !this.dead && this.sel === sel;
  }

  private loadDetail(sel: Selection): void {
    const seq = ++sel.detailSeq;
    sel.detailAt = this.tick();
    sel.detail = { state: 'loading', title: '', body: '', error: '' };
    sel.relatedSeq++;
    sel.related = { state: 'idle', q: '', hits: [], error: '' };
    api.fetchIssue(sel.id).then(
      d => {
        if (!this.live(sel) || seq !== sel.detailSeq) return;
        if (d == null) {
          sel.detail = { state: 'missing', title: '', body: '', error: '' };
        } else {
          sel.detail = { state: 'ok', title: d.title, body: d.body ?? '', error: '' };
          this.loadRelated(sel, d.title);
        }
        this.changed();
      },
      e => {
        if (!this.live(sel) || seq !== sel.detailSeq) return;
        sel.detail = { state: 'error', title: '', body: '', error: message(e) };
        this.changed();
      },
    );
  }

  retryDetail(): void {
    const sel = this.sel;
    if (!sel) return;
    this.loadDetail(sel);
    this.changed();
  }

  private loadRelated(sel: Selection, title: string): void {
    const seq = ++sel.relatedSeq;
    sel.related = { state: 'loading', q: title, hits: [], error: '' };
    api.search(title).then(
      hits => {
        if (!this.live(sel) || seq !== sel.relatedSeq) return;
        sel.related = { ...sel.related, state: 'ok', hits: Array.isArray(hits) ? hits : [] };
        this.changed();
      },
      e => {
        if (!this.live(sel) || seq !== sel.relatedSeq) return;
        sel.related = { ...sel.related, state: 'error', error: message(e) };
        this.changed();
      },
    );
  }

  private loadComments(sel: Selection): void {
    api.fetchComments(sel.id).then(
      items => {
        if (!this.live(sel)) return;
        sel.comments = { ...sel.comments, state: 'ok', items: Array.isArray(items) ? items : [] };
        this.changed();
      },
      e => {
        if (!this.live(sel)) return;
        sel.comments = { ...sel.comments, state: 'error', error: message(e) };
        this.changed();
      },
    );
  }

  private loadLabels(sel: Selection): void {
    const at = this.tick();
    api.fetchLabels(sel.id).then(
      labels => {
        if (!this.live(sel)) return;
        if (at > sel.labelBaseSeq) {
          sel.labelBase = Array.isArray(labels) ? labels : [];
          sel.labelBaseSeq = at;
        }
        sel.labels = { state: 'ok', error: '' };
        this.changed();
      },
      e => {
        if (!this.live(sel)) return;
        sel.labels = { state: 'error', error: message(e) };
        this.changed();
      },
    );
  }

  private detailError(sel: Selection | null, kind: Kind, text: string): void {
    if (sel && this.live(sel)) sel.errors[kind] = text;
  }

  // --- changes to an issue

  assign(id: number, user: string, fromRow: boolean): void {
    const seq = this.tick();
    const sel = fromRow ? null : this.sel;
    this.wantAssignee.set(id, { seq, v: user });
    if (fromRow) this.rowError = '';
    else if (sel) sel.errors.assign = '';
    this.changed();
    api.assign(id, user).then(
      r => {
        const done = this.doneAssignee.get(id);
        if (!done || done.seq < seq) this.doneAssignee.set(id, { seq, v: r && typeof r.assignee === 'string' ? r.assignee : user });
        if (this.wantAssignee.get(id)?.seq === seq) this.wantAssignee.delete(id);
        this.changed();
      },
      e => {
        if (this.wantAssignee.get(id)?.seq === seq) this.wantAssignee.delete(id);
        if (fromRow) this.rowError = `row error: ${message(e)}`;
        else this.detailError(sel, 'assign', `assign error: ${message(e)}`);
        this.changed();
      },
    );
  }

  rename(title: string): void {
    const sel = this.sel;
    if (!sel || title === '') return;
    const id = sel.id;
    const seq = this.tick();
    this.wantTitle.set(id, { seq, v: title });
    sel.errors.rename = '';
    this.changed();
    api.renameIssue(id, title).then(
      r => {
        const done = this.doneTitle.get(id);
        if (!done || done.seq < seq) this.doneTitle.set(id, { seq, v: r && typeof r.title === 'string' ? r.title : title });
        if (this.wantTitle.get(id)?.seq === seq) this.wantTitle.delete(id);
        this.changed();
      },
      e => {
        if (this.wantTitle.get(id)?.seq === seq) this.wantTitle.delete(id);
        this.detailError(sel, 'rename', `rename error: ${message(e)}`);
        this.changed();
      },
    );
  }

  close(id: number, fromRow: boolean): void {
    const seq = this.tick();
    const sel = fromRow ? null : this.sel;
    let want = this.wantClose.get(id);
    if (!want) this.wantClose.set(id, (want = new Set()));
    want.add(seq);
    if (fromRow) this.rowError = '';
    else if (sel) sel.errors.close = '';
    this.changed();
    const settle = () => {
      const w = this.wantClose.get(id);
      if (w) {
        w.delete(seq);
        if (w.size === 0) this.wantClose.delete(id);
      }
    };
    api.closeIssue(id).then(
      () => {
        settle();
        if (!this.doneClose.has(id)) this.doneClose.set(id, seq);
        this.changed();
      },
      e => {
        settle();
        if (fromRow) this.rowError = `row error: ${message(e)}`;
        else this.detailError(sel, 'close', `close error: ${message(e)}`);
        this.changed();
      },
    );
  }

  post(author: string, text: string): void {
    const sel = this.sel;
    if (!sel || text === '') return;
    const seq = this.tick();
    const entry = { seq, author, text, sent: false };
    sel.posts.push(entry);
    sel.errors.post = '';
    this.changed();
    api.addComment(sel.id, author, text).then(
      c => {
        if (c && typeof c.author === 'string' && typeof c.text === 'string') {
          entry.author = c.author;
          entry.text = c.text;
        }
        entry.sent = true;
        this.changed();
      },
      e => {
        sel.posts = sel.posts.filter(p => p !== entry);
        this.detailError(sel, 'post', `post error: ${message(e)}`);
        this.changed();
      },
    );
  }

  private shownLabels(sel: Selection): string[] {
    const out = sel.labelBase.filter(l => !sel.labelRemoves.has(l));
    for (const a of sel.labelAdds) {
      if (!sel.labelRemoves.has(a.label) && !out.includes(a.label)) out.push(a.label);
    }
    return out;
  }

  private settleLabels(sel: Selection, seq: number, labels: unknown): boolean {
    if (!Array.isArray(labels)) return false;
    if (seq > sel.labelBaseSeq) {
      sel.labelBase = labels.filter((l): l is string => typeof l === 'string');
      sel.labelBaseSeq = seq;
    }
    return true;
  }

  addLabel(label: string): void {
    const sel = this.sel;
    if (!sel || label === '' || this.shownLabels(sel).includes(label)) return;
    const seq = this.tick();
    const entry = { seq, label };
    sel.labelAdds.push(entry);
    sel.errors.label = '';
    this.changed();
    api.addLabel(sel.id, label).then(
      labels => {
        sel.labelAdds = sel.labelAdds.filter(a => a !== entry);
        if (!this.settleLabels(sel, seq, labels) && !sel.labelBase.includes(label)) {
          sel.labelBase = [...sel.labelBase, label];
        }
        this.changed();
      },
      e => {
        sel.labelAdds = sel.labelAdds.filter(a => a !== entry);
        this.detailError(sel, 'label', `label error: ${message(e)}`);
        this.changed();
      },
    );
  }

  removeLabel(label: string): void {
    const sel = this.sel;
    if (!sel || !this.shownLabels(sel).includes(label)) return;
    const seq = this.tick();
    sel.labelRemoves.set(label, seq);
    sel.errors.label = '';
    this.changed();
    const settle = () => {
      if (sel.labelRemoves.get(label) === seq) sel.labelRemoves.delete(label);
    };
    api.removeLabel(sel.id, label).then(
      labels => {
        settle();
        if (!this.settleLabels(sel, seq, labels)) sel.labelBase = sel.labelBase.filter(l => l !== label);
        this.changed();
      },
      e => {
        settle();
        this.detailError(sel, 'label', `label error: ${message(e)}`);
        this.changed();
      },
    );
  }

  // --- the snapshot

  private render(): IssuesVM {
    const f = this.filter;
    const vm: IssuesVM = {
      gen: this.gen,
      filter: f,
      listText: '',
      rows: [],
      closable: f === 'open',
      rowError: this.rowError,
      sel: 0,
      detailText: 'select an issue',
      hasIssue: false,
      heading: '',
      body: '',
      assignError: '',
      renameError: '',
      closeError: '',
      postError: '',
      labelError: '',
      commentsText: '',
      comments: [],
      labelsText: '',
      labels: [],
      relatedOn: false,
      relatedQuery: '',
      relatedText: '',
      related: [],
    };
    if (this.list.state === 'loading') vm.listText = `loading ${f} issues`;
    else if (this.list.state === 'error') vm.listText = `list error: ${this.list.error}`;
    else
      vm.rows = this.visibleRows().map(i => ({
        id: i.id,
        text: `#${i.id} ${i.title} (${i.assignee ?? 'unassigned'})`,
      }));

    const sel = this.sel;
    if (!sel) return vm;
    vm.sel = sel.id;
    const d = sel.detail;
    if (d.state === 'loading') vm.detailText = `loading #${sel.id}`;
    else if (d.state === 'missing') vm.detailText = `detail error: issue #${sel.id} not found`;
    else if (d.state === 'error') vm.detailText = `detail error: ${d.error}`;
    else {
      vm.detailText = '';
      vm.hasIssue = true;
      vm.heading = `#${sel.id} ${this.titleOf(sel.id, d.title, sel.detailAt)}`;
      vm.body = d.body;
    }
    vm.assignError = sel.errors.assign;
    vm.renameError = sel.errors.rename;
    vm.closeError = sel.errors.close;
    vm.postError = sel.errors.post;
    vm.labelError = sel.errors.label;

    const c = sel.comments;
    if (c.state === 'loading') vm.commentsText = 'loading comments';
    else if (c.state === 'error') vm.commentsText = `comments error: ${c.error}`;
    else vm.comments = c.items.map((x, i) => ({ key: `c${i}`, text: `${x.author}: ${x.text}` }));
    for (const p of sel.posts) {
      vm.comments.push({ key: `p${p.seq}`, text: p.sent ? `${p.author}: ${p.text}` : `${p.author}: ${p.text} (sending…)` });
    }

    if (sel.labelBaseSeq === 0 && sel.labels.state === 'loading') vm.labelsText = 'loading labels';
    else if (sel.labelBaseSeq === 0 && sel.labels.state === 'error') vm.labelsText = `labels error: ${sel.labels.error}`;
    vm.labels = this.shownLabels(sel);

    if (d.state === 'ok') {
      const r = sel.related;
      vm.relatedOn = true;
      vm.relatedQuery = r.q;
      if (r.state === 'ok') {
        vm.related = r.hits.slice(0, 3).map(h => ({ id: h.id, name: h.name, text: h.name }));
        if (vm.related.length === 0) vm.relatedText = 'no related help';
      } else if (r.state === 'error') vm.relatedText = `related help failed: ${r.error}`;
      else vm.relatedText = 'finding related help';
    }
    return vm;
  }
}

let issues: IssuesStore | null = null;

function issuesAt(gen: number): IssuesStore | null {
  return issues && issues.gen === gen && !issues.dead ? issues : null;
}

export function issuesView(gen: number): IssuesVM {
  if (!issues || issues.gen !== gen) {
    issues?.retire();
    issues = new IssuesStore(gen);
  }
  return live(issues.stream());
}

export function issueFilter(gen: number, filter: string): boolean {
  issuesAt(gen)?.setFilter(filter === 'closed' ? 'closed' : 'open');
  return true;
}

export function issueSelect(gen: number, id: number): boolean {
  issuesAt(gen)?.select(id);
  return true;
}

export function issueRetry(gen: number): boolean {
  issuesAt(gen)?.retryDetail();
  return true;
}

export function issueAssign(gen: number, id: number, user: string): boolean {
  issuesAt(gen)?.assign(id, user, true);
  return true;
}

export function issueAssignSelected(gen: number, user: string): boolean {
  const s = issuesAt(gen);
  const id = s ? s.selectedId() : 0;
  if (s && id) s.assign(id, user, false);
  return true;
}

export function issueClose(gen: number, id: number): boolean {
  issuesAt(gen)?.close(id, true);
  return true;
}

export function issueCloseSelected(gen: number): boolean {
  const s = issuesAt(gen);
  const id = s ? s.selectedId() : 0;
  if (s && id) s.close(id, false);
  return true;
}

export function issueRename(gen: number, title: string): boolean {
  issuesAt(gen)?.rename(title.trim());
  return true;
}

export function issuePost(gen: number, author: string, text: string): boolean {
  issuesAt(gen)?.post(author, text.trim());
  return true;
}

export function issueAddLabel(gen: number, label: string): boolean {
  issuesAt(gen)?.addLabel(label.trim());
  return true;
}

export function issueRemoveLabel(gen: number, label: string): boolean {
  issuesAt(gen)?.removeLabel(label);
  return true;
}

// ---------------------------------------------------------------------------
// The help page

class HelpStore {
  dead = false;
  private hub = new Hub<HelpVM>(() => this.render());

  private q = '';
  private searchSeq = 0;
  private search: { state: 'none' | 'short' | 'searching' | 'ok' | 'error'; error: string } = { state: 'none', error: '' };
  private shown: { q: string; hits: Hit[] } | null = null;

  private selId = 0;
  private itemSeq = 0;
  private item: { state: 'loading' | 'ok' | 'missing' | 'error'; name: string; blurb: string; error: string } = {
    state: 'loading',
    name: '',
    blurb: '',
    error: '',
  };

  constructor(readonly gen: number, query: string, hit: number) {
    this.setQuery(query);
    if (hit) this.select(hit);
  }

  stream(): ReadableStream<HelpVM> {
    return this.hub.stream();
  }

  retire(): void {
    this.dead = true;
  }

  private changed(): void {
    if (!this.dead) this.hub.notify();
  }

  setQuery(raw: string): void {
    const q = raw.trim();
    if (q === this.q) return;
    this.q = q;
    const seq = ++this.searchSeq;
    if (q.length === 0) {
      this.search = { state: 'none', error: '' };
      this.shown = null;
    } else if (q.length === 1) {
      this.search = { state: 'short', error: '' };
      this.shown = null;
    } else {
      this.search = { state: 'searching', error: '' };
      api.search(q).then(
        hits => {
          if (this.dead || seq !== this.searchSeq) return;
          this.search = { state: 'ok', error: '' };
          this.shown = { q, hits: Array.isArray(hits) ? hits : [] };
          this.changed();
        },
        e => {
          if (this.dead || seq !== this.searchSeq) return;
          this.search = { state: 'error', error: message(e) };
          this.shown = null;
          this.changed();
        },
      );
    }
    this.changed();
  }

  select(id: number): void {
    if (id === this.selId) return;
    this.selId = id;
    this.loadItem();
  }

  retryItem(): void {
    if (this.selId) this.loadItem();
  }

  private loadItem(): void {
    const id = this.selId;
    const seq = ++this.itemSeq;
    this.item = { state: 'loading', name: '', blurb: '', error: '' };
    this.changed();
    api.fetchItem(id).then(
      it => {
        if (this.dead || seq !== this.itemSeq) return;
        this.item =
          it == null
            ? { state: 'missing', name: '', blurb: '', error: '' }
            : { state: 'ok', name: it.name, blurb: it.blurb ?? '', error: '' };
        this.changed();
      },
      e => {
        if (this.dead || seq !== this.itemSeq) return;
        this.item = { state: 'error', name: '', blurb: '', error: message(e) };
        this.changed();
      },
    );
  }

  private render(): HelpVM {
    const vm: HelpVM = {
      gen: this.gen,
      resultsText: '',
      countText: '',
      hits: [],
      itemText: 'pick a result',
      itemName: '',
      itemBlurb: '',
      itemRetry: false,
    };
    const s = this.search.state;
    if (s === 'short') vm.resultsText = `too short: ${this.q}`;
    else if (s === 'searching') vm.resultsText = 'searching…';
    else if (s === 'error') vm.resultsText = `search failed: ${this.search.error}`;
    if (this.shown && (s === 'ok' || s === 'searching')) {
      vm.countText = `${this.shown.hits.length} results for ${this.shown.q}`;
      vm.hits = this.shown.hits.map(h => ({ id: h.id, name: h.name, text: h.id === this.selId ? `> ${h.name}` : h.name }));
    }
    if (this.selId) {
      const it = this.item;
      if (it.state === 'loading') vm.itemText = 'loading…';
      else if (it.state === 'missing') vm.itemText = `item ${this.selId} not found`;
      else if (it.state === 'error') {
        vm.itemText = `failed: ${it.error}`;
        vm.itemRetry = true;
      } else {
        vm.itemText = '';
        vm.itemName = it.name;
        vm.itemBlurb = it.blurb;
      }
    }
    return vm;
  }
}

let help: HelpStore | null = null;

function helpAt(gen: number): HelpStore | null {
  return help && help.gen === gen && !help.dead ? help : null;
}

export function helpView(gen: number, query: string, hit: number): HelpVM {
  if (!help || help.gen !== gen) {
    help?.retire();
    help = new HelpStore(gen, query, hit);
  }
  return live(help.stream());
}

export function helpQuery(gen: number, query: string): boolean {
  helpAt(gen)?.setQuery(query);
  return true;
}

export function helpSelect(gen: number, id: number): boolean {
  helpAt(gen)?.select(id);
  return true;
}

export function helpRetryItem(gen: number): boolean {
  helpAt(gen)?.retryItem();
  return true;
}

// ---------------------------------------------------------------------------
// The settings page

type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';
type Settings = { name: string; theme: Theme; density: Density };

const line = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`;

class SettingsStore {
  dead = false;
  private hub = new Hub<SettingsVM>(() => this.render());
  private loadSeq = 0;
  private load: { state: 'loading' | 'ok' | 'error'; error: string; settings: Settings | null } = {
    state: 'loading',
    error: '',
    settings: null,
  };
  private saved: Settings | null = null;
  private savedSeq = 0;
  private saveSeq = 0;
  private saving: { seq: number; s: Settings }[] = [];
  private saveError = '';

  constructor(readonly gen: number) {
    this.loadSettings();
  }

  stream(): ReadableStream<SettingsVM> {
    return this.hub.stream();
  }

  retire(): void {
    this.dead = true;
  }

  private changed(): void {
    if (!this.dead) this.hub.notify();
  }

  loadSettings(): void {
    if (this.load.state === 'ok') return;
    const seq = ++this.loadSeq;
    this.load = { state: 'loading', error: '', settings: null };
    this.changed();
    api.loadSettings().then(
      s => {
        if (this.dead || seq !== this.loadSeq) return;
        this.load = { state: 'ok', error: '', settings: s };
        this.saved = s;
        this.changed();
      },
      e => {
        if (this.dead || seq !== this.loadSeq) return;
        this.load = { state: 'error', error: message(e), settings: null };
        this.changed();
      },
    );
  }

  save(s: Settings): void {
    if (this.load.state !== 'ok') return;
    const seq = ++this.saveSeq;
    const entry = { seq, s };
    this.saving.push(entry);
    this.saveError = '';
    this.changed();
    api.saveSettings({ ...s }).then(
      r => {
        this.saving = this.saving.filter(x => x !== entry);
        if (seq > this.savedSeq) {
          this.saved = r && typeof r.name === 'string' ? r : s;
          this.savedSeq = seq;
        }
        this.changed();
      },
      e => {
        this.saving = this.saving.filter(x => x !== entry);
        if (seq === this.saveSeq) this.saveError = `Save failed: ${message(e)}`;
        this.changed();
      },
    );
  }

  private render(): SettingsVM {
    const l = this.load;
    const loaded = l.settings;
    const latest = this.saving.length ? this.saving[this.saving.length - 1] : null;
    let savedLine = '';
    if (latest) savedLine = `${line(latest.s)} (saving…)`;
    else if (this.saved) savedLine = line(this.saved);
    return {
      gen: this.gen,
      loadState: l.state,
      loadText:
        l.state === 'loading' ? 'Loading settings…' : l.state === 'error' ? `Could not load settings: ${l.error}` : '',
      name: loaded?.name ?? '',
      theme: loaded?.theme ?? 'light',
      density: loaded?.density ?? 'comfortable',
      savedLine,
      saveError: this.saveError,
    };
  }
}

let settings: SettingsStore | null = null;

function settingsAt(gen: number): SettingsStore | null {
  return settings && settings.gen === gen && !settings.dead ? settings : null;
}

export function settingsView(gen: number): SettingsVM {
  if (!settings || settings.gen !== gen) {
    settings?.retire();
    settings = new SettingsStore(gen);
  }
  return live(settings.stream());
}

export function settingsRetryLoad(gen: number): boolean {
  settingsAt(gen)?.loadSettings();
  return true;
}

export function settingsSave(gen: number, name: string, theme: string, density: string): boolean {
  settingsAt(gen)?.save({
    name,
    theme: theme === 'dark' ? 'dark' : 'light',
    density: density === 'compact' ? 'compact' : 'comfortable',
  });
  return true;
}
