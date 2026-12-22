import * as api from './src/api.js';

// The app's data lives here. Each page reads one live view of it: a named
// export that returns a ReadableStream of snapshots, so an optimistic change or
// a late answer reaches the screen as soon as it happens. Contract keeps the
// inputs (filter, selection, query, drafts) and sends commands as mutations.

type Issue = { id: number; title: string; assignee: string | null };
type IssueDetail = { id: number; title: string; body: string };
type Comment = { author: string; text: string };
type Hit = { id: number; name: string };
type Item = { id: number; name: string; blurb: string };

const message = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : String(e);

// ---------------------------------------------------------------- streams

type Subscriber = () => void;

function live<T>(subs: Set<Subscriber>, snapshot: () => T): ReadableStream<T> {
  let push: Subscriber | null = null;
  return new ReadableStream<T>({
    start(controller) {
      push = () => {
        try {
          controller.enqueue(snapshot());
        } catch {
          if (push) subs.delete(push);
        }
      };
      subs.add(push);
      push();
    },
    cancel() {
      if (push) subs.delete(push);
      push = null;
    },
  });
}

const countSubs = new Set<Subscriber>();
const issueSubs = new Set<Subscriber>();
const helpSubs = new Set<Subscriber>();
const notify = (subs: Set<Subscriber>) => {
  for (const push of [...subs]) push();
};
const emitIssues = () => {
  notify(issueSubs);
  notify(countSubs);
};

let seq = 0;
const nextToken = () => ++seq;

// ------------------------------------------- optimistic changes (app-wide)
// Keyed by issue id; the latest change of each kind wins. A change that
// settles removes itself only if no newer change replaced it.

const assigning = new Map<number, { user: string; token: number }>();
const renaming = new Map<number, { title: string; token: number }>();
const closing = new Map<number, number>();

// The open-issue count: the last open list the issues page loaded.
let countBase: Issue[] | null = null;

// Each view export answers its shape as a live stream of snapshots; the web
// host reads every snapshot the stream gives while the resource holds it.
const asView = <T>(stream: ReadableStream<unknown>): T => stream as unknown as T;

type CountView = { known: boolean; count: number };

export function openCount(): CountView {
  return asView<CountView>(live(countSubs, (): CountView => ({
    known: countBase !== null,
    count: countBase ? countBase.filter(i => !closing.has(i.id)).length : 0,
  })));
}

// ------------------------------------------------------------ issues page

type LabelOp = { token: number; kind: 'add' | 'remove'; label: string };
type Post = { token: number; author: string; text: string };
type Load = 'loading' | 'ok' | 'missing' | 'error';

type IssuesStore = {
  session: number;
  filter: 'open' | 'closed';
  listToken: number;
  listState: Load;
  listError: string;
  base: Issue[];
  rowError: string;

  sel: number;
  ctx: number; // changes with every selection; late answers for an old one are dropped
  detailToken: number;
  detailState: Load;
  detail: IssueDetail | null;
  detailError: string;
  assignError: string;
  renameError: string;
  closeError: string;
  postError: string;
  labelError: string;

  commentsToken: number;
  commentsState: Load;
  comments: Comment[];
  commentsError: string;
  posts: Post[];

  labelsToken: number;
  labelsState: Load;
  labels: string[];
  labelsError: string;
  labelOps: LabelOp[];

  relatedToken: number;
  relatedState: 'idle' | 'loading' | 'ok' | 'error';
  relatedTitle: string;
  related: Hit[];
  relatedError: string;
};

let S: IssuesStore | null = null;

// The last related search, so opening one of its hits shows its results.
let relatedSeed: { title: string; hits: Hit[] } | null = null;

function freshIssues(session: number): IssuesStore {
  return {
    session,
    filter: 'open',
    listToken: 0,
    listState: 'loading',
    listError: '',
    base: [],
    rowError: '',
    sel: -1,
    ctx: nextToken(),
    detailToken: 0,
    detailState: 'loading',
    detail: null,
    detailError: '',
    assignError: '',
    renameError: '',
    closeError: '',
    postError: '',
    labelError: '',
    commentsToken: 0,
    commentsState: 'loading',
    comments: [],
    commentsError: '',
    posts: [],
    labelsToken: 0,
    labelsState: 'loading',
    labels: [],
    labelsError: '',
    labelOps: [],
    relatedToken: 0,
    relatedState: 'idle',
    relatedTitle: '',
    related: [],
    relatedError: '',
  };
}

function loadList(st: IssuesStore) {
  const token = nextToken();
  const filter = st.filter;
  st.listToken = token;
  st.listState = 'loading';
  st.listError = '';
  st.base = [];
  api.fetchIssues(filter).then(
    issues => {
      if (S !== st || st.listToken !== token) return;
      st.base = issues;
      st.listState = 'ok';
      if (filter === 'open') countBase = issues.slice();
      emitIssues();
    },
    e => {
      if (S !== st || st.listToken !== token) return;
      st.listState = 'error';
      st.listError = message(e);
      emitIssues();
    },
  );
}

function loadDetail(st: IssuesStore) {
  const token = nextToken();
  const id = st.sel;
  st.detailToken = token;
  st.detailState = 'loading';
  st.detailError = '';
  api.fetchIssue(id).then(
    d => {
      if (S !== st || st.detailToken !== token) return;
      if (d === null) {
        st.detail = null;
        st.detailState = 'missing';
      } else {
        st.detail = d;
        st.detailState = 'ok';
        findRelated(st, d.title);
      }
      emitIssues();
    },
    e => {
      if (S !== st || st.detailToken !== token) return;
      st.detail = null;
      st.detailState = 'error';
      st.detailError = message(e);
      emitIssues();
    },
  );
}

function findRelated(st: IssuesStore, title: string) {
  if (st.relatedTitle === title && (st.relatedState === 'loading' || st.relatedState === 'ok')) return;
  const token = nextToken();
  st.relatedToken = token;
  st.relatedTitle = title;
  st.relatedState = 'loading';
  st.relatedError = '';
  st.related = [];
  api.search(title).then(
    hits => {
      if (S !== st || st.relatedToken !== token) return;
      st.related = hits;
      st.relatedState = 'ok';
      relatedSeed = { title, hits };
      emitIssues();
    },
    e => {
      if (S !== st || st.relatedToken !== token) return;
      st.relatedState = 'error';
      st.relatedError = message(e);
      emitIssues();
    },
  );
}

function loadComments(st: IssuesStore) {
  const token = nextToken();
  st.commentsToken = token;
  st.commentsState = 'loading';
  api.fetchComments(st.sel).then(
    cs => {
      if (S !== st || st.commentsToken !== token) return;
      st.comments = cs;
      st.commentsState = 'ok';
      emitIssues();
    },
    e => {
      if (S !== st || st.commentsToken !== token) return;
      st.commentsState = 'error';
      st.commentsError = message(e);
      emitIssues();
    },
  );
}

function loadLabels(st: IssuesStore) {
  const token = nextToken();
  st.labelsToken = token;
  st.labelsState = 'loading';
  api.fetchLabels(st.sel).then(
    ls => {
      if (S !== st || st.labelsToken !== token) return;
      st.labels = ls;
      st.labelsState = 'ok';
      emitIssues();
    },
    e => {
      if (S !== st || st.labelsToken !== token) return;
      st.labelsState = 'error';
      st.labelsError = message(e);
      emitIssues();
    },
  );
}

function selectIssue(st: IssuesStore, id: number) {
  st.sel = id;
  st.ctx = nextToken();
  st.detail = null;
  st.detailError = '';
  st.assignError = '';
  st.renameError = '';
  st.closeError = '';
  st.postError = '';
  st.labelError = '';
  st.comments = [];
  st.commentsError = '';
  st.posts = [];
  st.labels = [];
  st.labelsError = '';
  st.labelOps = [];
  st.relatedToken = nextToken();
  st.relatedState = 'idle';
  st.relatedTitle = '';
  st.related = [];
  st.relatedError = '';
  st.detailToken = nextToken();
  st.commentsToken = nextToken();
  st.labelsToken = nextToken();
  if (id < 0) return;
  loadDetail(st);
  loadComments(st);
  loadLabels(st);
}

function syncIssues(session: number, filter: string, sel: number) {
  const f = filter === 'closed' ? 'closed' : 'open';
  if (!S || S.session !== session) {
    S = freshIssues(session);
    S.filter = f;
    loadList(S);
    selectIssue(S, sel);
    return;
  }
  if (S.filter !== f) {
    S.filter = f;
    loadList(S);
  }
  if (S.sel !== sel) selectIssue(S, sel);
}

/** The store a command acts on: the current one, with `id` selected for a detail command. */
function storeFor(session: number, detailId?: number): IssuesStore | null {
  if (!S || S.session !== session) return null;
  if (detailId !== undefined && S.sel !== detailId) selectIssue(S, detailId);
  return S;
}

function shownLabels(st: IssuesStore): string[] {
  let out = st.labels.slice();
  for (const op of st.labelOps) {
    if (op.kind === 'add') {
      if (!out.includes(op.label)) out.push(op.label);
    } else {
      out = out.filter(l => l !== op.label);
    }
  }
  return out;
}

function rowText(i: Issue): string {
  const title = renaming.get(i.id)?.title ?? i.title;
  const who = assigning.get(i.id)?.user ?? i.assignee;
  return `#${i.id} ${title} (${who ?? 'unassigned'})`;
}

type IssuesView = {
  ready: boolean;
  session: number;
  filter: string;
  sel: number;
  listStatus: string;
  rows: { id: number; text: string }[];
  showRowClose: boolean;
  rowError: string;
  detailStatus: string;
  hasIssue: boolean;
  heading: string;
  body: string;
  assignError: string;
  renameError: string;
  closeError: string;
  postError: string;
  labelError: string;
  commentsStatus: string;
  comments: { key: string; text: string }[];
  labelsStatus: string;
  labels: { key: string; name: string }[];
  relatedStatus: string;
  related: { id: number; name: string }[];
  relatedQuery: string;
};

function emptyIssues(): IssuesView {
  return {
    ready: false,
    session: -1,
    filter: '',
    sel: -1,
    listStatus: '',
    rows: [] as { id: number; text: string }[],
    showRowClose: false,
    rowError: '',
    detailStatus: '',
    hasIssue: false,
    heading: '',
    body: '',
    assignError: '',
    renameError: '',
    closeError: '',
    postError: '',
    labelError: '',
    commentsStatus: '',
    comments: [] as { key: string; text: string }[],
    labelsStatus: '',
    labels: [] as { key: string; name: string }[],
    relatedStatus: '',
    related: [] as Hit[],
    relatedQuery: '',
  };
}

function issuesSnapshot(): IssuesView {
  const st = S;
  if (!st) return emptyIssues();
  const listOk = st.listState === 'ok';
  const rows = listOk
    ? st.base
        .filter(i => !(st.filter === 'open' && closing.has(i.id)))
        .map(i => ({ id: i.id, text: rowText(i) }))
    : [];
  const listStatus =
    st.listState === 'loading'
      ? `loading ${st.filter} issues`
      : st.listState === 'error'
        ? `list error: ${st.listError}`
        : '';
  const d = st.detail;
  const detailStatus =
    st.sel < 0
      ? 'select an issue'
      : st.detailState === 'loading'
        ? `loading #${st.sel}`
        : st.detailState === 'missing'
          ? `detail error: issue #${st.sel} not found`
          : st.detailState === 'error'
            ? `detail error: ${st.detailError}`
            : '';
  const hasIssue = st.sel >= 0 && st.detailState === 'ok' && d !== null;
  const posts = st.posts.map(p => ({ key: `p${p.token}`, text: `${p.author}: ${p.text} (sending…)` }));
  const comments =
    st.commentsState === 'ok'
      ? st.comments.map((c, i) => ({ key: `c${i}`, text: `${c.author}: ${c.text}` })).concat(posts)
      : posts;
  const seen = new Map<string, number>();
  const labels = shownLabels(st).map(name => {
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return { key: n === 1 ? name : `${name}#${n}`, name };
  });
  return {
    ready: true,
    session: st.session,
    filter: st.filter,
    sel: st.sel,
    listStatus,
    rows,
    showRowClose: listOk && st.filter === 'open',
    rowError: st.rowError,
    detailStatus,
    hasIssue,
    heading: hasIssue && d ? `#${d.id} ${renaming.get(d.id)?.title ?? d.title}` : '',
    body: hasIssue && d ? d.body : '',
    assignError: st.assignError,
    renameError: st.renameError,
    closeError: st.closeError,
    postError: st.postError,
    labelError: st.labelError,
    commentsStatus:
      st.commentsState === 'loading'
        ? 'loading comments'
        : st.commentsState === 'error'
          ? `comments error: ${st.commentsError}`
          : '',
    comments,
    labelsStatus:
      st.labelsState === 'loading'
        ? 'loading labels'
        : st.labelsState === 'error'
          ? `labels error: ${st.labelsError}`
          : '',
    labels,
    relatedStatus:
      st.relatedState === 'loading' || st.relatedState === 'idle'
        ? 'finding related help'
        : st.relatedState === 'error'
          ? `related help failed: ${st.relatedError}`
          : st.related.length === 0
            ? 'no related help'
            : '',
    related: st.relatedState === 'ok' ? st.related.slice(0, 3).map(h => ({ id: h.id, name: h.name })) : [],
    relatedQuery: st.relatedTitle,
  };
}


export function issuesView(session: number, filter: string, sel: number): IssuesView {
  syncIssues(session, filter, sel);
  return asView<IssuesView>(live(issueSubs, issuesSnapshot));
}

/** Assign issue `id` to `user`; `from` is "row" for a row's button, else the detail's. */
export function deskAssign(session: number, id: number, user: string, from: string): boolean {
  const fromRow = from === 'row';
  const st = storeFor(session, fromRow ? undefined : id);
  if (!st || user === '') return false;
  const ctx = st.ctx;
  if (fromRow) st.rowError = '';
  else st.assignError = '';
  const token = nextToken();
  assigning.set(id, { user, token });
  emitIssues();
  api.assign(id, user).then(
    r => {
      if (assigning.get(id)?.token === token) assigning.delete(id);
      const who = r && typeof r.assignee === 'string' ? r.assignee : user;
      if (S) S.base = S.base.map(i => (i.id === id ? { ...i, assignee: who } : i));
      emitIssues();
    },
    e => {
      if (assigning.get(id)?.token === token) assigning.delete(id);
      if (S === st) {
        if (fromRow) st.rowError = `row error: ${message(e)}`;
        else if (st.ctx === ctx) st.assignError = `assign error: ${message(e)}`;
      }
      emitIssues();
    },
  );
  return true;
}

export function deskRename(session: number, id: number, title: string): boolean {
  const st = storeFor(session, id);
  const next = title.trim();
  if (!st || next === '') return false;
  const ctx = st.ctx;
  st.renameError = '';
  const token = nextToken();
  renaming.set(id, { title: next, token });
  emitIssues();
  api.renameIssue(id, next).then(
    r => {
      if (renaming.get(id)?.token === token) renaming.delete(id);
      const t = r && typeof r.title === 'string' ? r.title : next;
      if (S) {
        S.base = S.base.map(i => (i.id === id ? { ...i, title: t } : i));
        if (S.detail && S.detail.id === id) S.detail = { ...S.detail, title: t };
      }
      emitIssues();
    },
    e => {
      if (renaming.get(id)?.token === token) renaming.delete(id);
      if (S === st && st.ctx === ctx) st.renameError = `rename error: ${message(e)}`;
      emitIssues();
    },
  );
  return true;
}

export function deskClose(session: number, id: number, from: string): boolean {
  const fromRow = from === 'row';
  const st = storeFor(session, fromRow ? undefined : id);
  if (!st) return false;
  const ctx = st.ctx;
  if (fromRow) st.rowError = '';
  else st.closeError = '';
  const token = nextToken();
  closing.set(id, token);
  emitIssues();
  api.closeIssue(id).then(
    () => {
      if (closing.get(id) === token) closing.delete(id);
      if (countBase) countBase = countBase.filter(i => i.id !== id);
      if (S && S.filter === 'open') S.base = S.base.filter(i => i.id !== id);
      emitIssues();
    },
    e => {
      if (closing.get(id) === token) closing.delete(id);
      if (S === st) {
        if (fromRow) st.rowError = `row error: ${message(e)}`;
        else if (st.ctx === ctx) st.closeError = `close error: ${message(e)}`;
      }
      emitIssues();
    },
  );
  return true;
}

export function deskRetryIssue(session: number, id: number): boolean {
  const st = storeFor(session, id);
  if (!st || id < 0) return false;
  loadDetail(st);
  emitIssues();
  return true;
}

export function deskPost(session: number, id: number, author: string, text: string): boolean {
  const st = storeFor(session, id);
  const body = text.trim();
  if (!st || body === '') return false;
  const ctx = st.ctx;
  st.postError = '';
  const token = nextToken();
  st.posts = st.posts.concat([{ token, author, text: body }]);
  emitIssues();
  api.addComment(id, author, body).then(
    c => {
      if (S !== st || st.ctx !== ctx) return;
      st.posts = st.posts.filter(p => p.token !== token);
      const saved =
        c && typeof c.author === 'string' && typeof c.text === 'string' ? c : { author, text: body };
      if (st.commentsState === 'ok') st.comments = st.comments.concat([saved]);
      emitIssues();
    },
    e => {
      if (S !== st || st.ctx !== ctx) return;
      st.posts = st.posts.filter(p => p.token !== token);
      st.postError = `post error: ${message(e)}`;
      emitIssues();
    },
  );
  return true;
}

function labelChange(st: IssuesStore, id: number, kind: 'add' | 'remove', label: string) {
  const ctx = st.ctx;
  st.labelError = '';
  const token = nextToken();
  st.labelOps = st.labelOps.concat([{ token, kind, label }]);
  emitIssues();
  const call = kind === 'add' ? api.addLabel(id, label) : api.removeLabel(id, label);
  call.then(
    labels => {
      if (S !== st || st.ctx !== ctx) return;
      st.labelOps = st.labelOps.filter(op => op.token !== token);
      if (Array.isArray(labels)) {
        // The server's answer is newer than any list still loading.
        st.labelsToken = nextToken();
        st.labels = labels;
        st.labelsState = 'ok';
      }
      emitIssues();
    },
    e => {
      if (S !== st || st.ctx !== ctx) return;
      st.labelOps = st.labelOps.filter(op => op.token !== token);
      st.labelError = `label error: ${message(e)}`;
      emitIssues();
    },
  );
}

export function deskAddLabel(session: number, id: number, label: string): boolean {
  const st = storeFor(session, id);
  const name = label.trim();
  if (!st || name === '' || shownLabels(st).includes(name)) return false;
  labelChange(st, id, 'add', name);
  return true;
}

export function deskRemoveLabel(session: number, id: number, label: string): boolean {
  const st = storeFor(session, id);
  if (!st || !shownLabels(st).includes(label)) return false;
  labelChange(st, id, 'remove', label);
  return true;
}

// -------------------------------------------------------------- help page

type HelpStore = {
  session: number;
  query: string;
  asked: string;
  searchToken: number;
  searchState: 'idle' | 'loading' | 'ok' | 'error';
  searchError: string;
  results: Hit[] | null;
  resultsFor: string;
  sel: number;
  itemToken: number;
  itemState: Load;
  item: Item | null;
  itemError: string;
};

let H: HelpStore | null = null;

function freshHelp(session: number, query: string): HelpStore {
  const h: HelpStore = {
    session,
    query: '',
    asked: '',
    searchToken: 0,
    searchState: 'idle',
    searchError: '',
    results: null,
    resultsFor: '',
    sel: -1,
    itemToken: 0,
    itemState: 'loading',
    item: null,
    itemError: '',
  };
  // Opening a related hit shows the results its issue's search already found.
  if (query.length >= 2 && relatedSeed && relatedSeed.title === query) {
    h.query = query;
    h.asked = query;
    h.results = relatedSeed.hits.slice();
    h.resultsFor = query;
    h.searchState = 'ok';
  }
  return h;
}

function runSearch(h: HelpStore, q: string) {
  const token = nextToken();
  h.asked = q;
  h.searchToken = token;
  h.searchState = 'loading';
  h.searchError = '';
  api.search(q).then(
    hits => {
      if (H !== h || h.searchToken !== token) return;
      h.results = hits;
      h.resultsFor = q;
      h.searchState = 'ok';
      notify(helpSubs);
    },
    e => {
      if (H !== h || h.searchToken !== token) return;
      h.results = null;
      h.searchState = 'error';
      h.searchError = message(e);
      notify(helpSubs);
    },
  );
}

function loadItem(h: HelpStore) {
  const token = nextToken();
  const id = h.sel;
  h.itemToken = token;
  h.itemState = 'loading';
  h.item = null;
  h.itemError = '';
  api.fetchItem(id).then(
    item => {
      if (H !== h || h.itemToken !== token) return;
      h.item = item;
      h.itemState = item === null ? 'missing' : 'ok';
      notify(helpSubs);
    },
    e => {
      if (H !== h || h.itemToken !== token) return;
      h.itemState = 'error';
      h.itemError = message(e);
      notify(helpSubs);
    },
  );
}

function syncHelp(session: number, query: string, sel: number) {
  if (!H || H.session !== session) H = freshHelp(session, query);
  const h = H;
  if (h.query !== query) {
    h.query = query;
    if (query.length < 2) {
      h.searchToken = nextToken();
      h.asked = '';
      h.searchState = 'idle';
      h.results = null;
      h.resultsFor = '';
    } else if (h.asked !== query) {
      runSearch(h, query);
    }
  }
  if (h.sel !== sel) {
    h.sel = sel;
    h.itemToken = nextToken();
    h.item = null;
    if (sel >= 0) loadItem(h);
  }
}

type HelpView = {
  ready: boolean;
  session: number;
  query: string;
  sel: number;
  status: string;
  countLine: string;
  hits: { key: string; id: number; text: string }[];
  itemStatus: string;
  itemName: string;
  itemBlurb: string;
  itemFailed: boolean;
};

function helpSnapshot(): HelpView {
  const h = H;
  if (!h) {
    return {
      ready: false,
      session: -1,
      query: '',
      sel: -1,
      status: '',
      countLine: '',
      hits: [] as { key: string; id: number; text: string }[],
      itemStatus: '',
      itemName: '',
      itemBlurb: '',
      itemFailed: false,
    };
  }
  const q = h.query;
  let status = '';
  let countLine = '';
  let hits: { key: string; id: number; text: string }[] = [];
  if (q.length === 1) {
    status = `too short: ${q}`;
  } else if (q.length >= 2) {
    if (h.searchState === 'loading') status = 'searching…';
    else if (h.searchState === 'error') status = `search failed: ${h.searchError}`;
    if (h.searchState !== 'error' && h.results) {
      countLine = `${h.results.length} results for ${h.resultsFor}`;
      hits = h.results.map((r, i) => ({
        key: `${i}:${r.id}`,
        id: r.id,
        text: `${r.id === h.sel ? '> ' : ''}${r.name}`,
      }));
    }
  }
  const it = h.item;
  return {
    ready: true,
    session: h.session,
    query: q,
    sel: h.sel,
    status,
    countLine,
    hits,
    itemStatus:
      h.sel < 0
        ? 'pick a result'
        : h.itemState === 'loading'
          ? 'loading…'
          : h.itemState === 'missing'
            ? `item ${h.sel} not found`
            : h.itemState === 'error'
              ? `failed: ${h.itemError}`
              : '',
    itemName: h.itemState === 'ok' && it ? it.name : '',
    itemBlurb: h.itemState === 'ok' && it ? it.blurb : '',
    itemFailed: h.sel >= 0 && h.itemState === 'error',
  };
}


export function helpView(session: number, query: string, sel: number): HelpView {
  syncHelp(session, query, sel);
  return asView<HelpView>(live(helpSubs, helpSnapshot));
}

export function helpRetryItem(session: number, id: number): boolean {
  const h = H;
  if (!h || h.session !== session || h.sel !== id || id < 0) return false;
  loadItem(h);
  notify(helpSubs);
  return true;
}

// ---------------------------------------------------------- settings page
// These replies never fail: each carries its outcome and the visit it was
// asked for, so a late answer from an earlier visit is ignored.

type SettingsReply = {
  session: number;
  ok: boolean;
  reason: string;
  name: string;
  theme: string;
  density: string;
};

const settingsReply = (
  session: number,
  s: { name: string; theme: string; density: string },
): SettingsReply => ({
  session,
  ok: true,
  reason: '',
  name: String(s.name),
  theme: String(s.theme),
  density: String(s.density),
});

const settingsFailure = (session: number, e: unknown): SettingsReply => ({
  session,
  ok: false,
  reason: message(e),
  name: '',
  theme: '',
  density: '',
});

export async function settingsLoad(session: number): Promise<SettingsReply> {
  try {
    return settingsReply(session, await api.loadSettings());
  } catch (e) {
    return settingsFailure(session, e);
  }
}

export async function settingsSave(
  session: number,
  name: string,
  theme: string,
  density: string,
): Promise<SettingsReply> {
  try {
    const saved = await api.saveSettings({
      name,
      theme: theme === 'dark' ? 'dark' : 'light',
      density: density === 'compact' ? 'compact' : 'comfortable',
    });
    return settingsReply(session, saved);
  } catch (e) {
    return settingsFailure(session, e);
  }
}
