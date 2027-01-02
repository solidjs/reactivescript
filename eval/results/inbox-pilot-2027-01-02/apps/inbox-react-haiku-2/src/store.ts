import * as api from "./api.js";
import type { Folder, Message, Row } from "./api.js";

/** a change sent to the server */
export type Op =
  | { kind: "unread"; ids: number[]; unread: boolean }
  | { kind: "move"; ids: number[]; folder: Folder };

export interface Counts {
  inbox: number;
  archive: number;
}

type BulkKind = "read" | "unread" | "archive" | "inbox";
type ActionKey = "read" | "unread" | "archive" | "inbox";

export interface Snapshot {
  folder: Folder;
  typed: string;
  /** unread counts as shown, pending changes included; null until loaded */
  counts: Counts | null;
  /** rows on screen: the open folder's threads, or the search results */
  rows: Row[];
  rowsFromSearch: boolean;
  listState: "loading" | "error" | "ready";
  listError: string | null;
  resultsFor: string | null;
  searching: boolean;
  checked: number[];
  selectedCount: number;
  enabled: Record<ActionKey, boolean>;
  statusText: string;
  statusRetry: boolean;
  lastChange: string | null;
  changeError: string | null;
  openId: number | null;
  openRow: Row | null;
  openState: "none" | "loading" | "error" | "ready";
  openMessages: Message[];
  openError: string | null;
}

export interface Store {
  subscribe(listener: () => void): () => void;
  getSnapshot(): Snapshot;
  start(): () => void;
  setTyped(value: string): void;
  openFolder(f: Folder): void;
  retry(): void;
  retryUpdate(): void;
  toggle(id: number): void;
  bulk(kind: BulkKind): void;
  undo(): void;
  open(id: number): void;
  keepUnread(): void;
  archiveOpen(): void;
  retryThread(): void;
}

interface Pending {
  seq: number;
  op: Op;
  acked: boolean;
}

interface Tracked {
  seq: number;
  label: string;
  undo: Op;
}

interface BulkSpec {
  keep: (r: Row) => boolean;
  run: (ids: number[]) => Op;
  back: (ids: number[]) => Op;
  says: string;
}

const BULK: Record<BulkKind, BulkSpec> = {
  read: {
    keep: r => r.unread,
    run: ids => ({ kind: "unread", ids, unread: false }),
    back: ids => ({ kind: "unread", ids, unread: true }),
    says: "marked read",
  },
  unread: {
    keep: r => !r.unread,
    run: ids => ({ kind: "unread", ids, unread: true }),
    back: ids => ({ kind: "unread", ids, unread: false }),
    says: "marked unread",
  },
  archive: {
    keep: r => r.folder === "inbox",
    run: ids => ({ kind: "move", ids, folder: "archive" }),
    back: ids => ({ kind: "move", ids, folder: "inbox" }),
    says: "archived",
  },
  inbox: {
    keep: r => r.folder === "archive",
    run: ids => ({ kind: "move", ids, folder: "inbox" }),
    back: ids => ({ kind: "move", ids, folder: "archive" }),
    says: "moved to inbox",
  },
};

const FOLDERS: Folder[] = ["inbox", "archive"];
const OTHER: Record<Folder, Folder> = { inbox: "archive", archive: "inbox" };
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const newestFirst = (a: Row, b: Row) => b.at - a.at;

function applyOp(rows: Map<number, Row>, op: Op): void {
  for (const id of op.ids) {
    const r = rows.get(id);
    if (!r) continue;
    rows.set(id, op.kind === "unread" ? { ...r, unread: op.unread } : { ...r, folder: op.folder });
  }
}

/** `c` moved from the counts `from` to the counts `to` */
function shiftCounts(c: Counts, from: Map<number, Row>, to: Map<number, Row>): Counts {
  const out: Counts = { ...c };
  for (const [id, a] of from) {
    const b = to.get(id);
    if (!b || (a.folder === b.folder && a.unread === b.unread)) continue;
    if (a.unread) out[a.folder] -= 1;
    if (b.unread) out[b.folder] += 1;
  }
  return out;
}

interface ListView {
  rows: Row[];
  fromSearch: boolean;
  state: "loading" | "error" | "ready";
  error: string | null;
  resultsFor: string | null;
  searching: boolean;
}

/**
 * The client's copy of the mailbox. `base` is the last server state the app has applied;
 * `pending` are the changes sent and not yet applied to base, laid over it in send order.
 * Every screen reads the same overlay, so the places agree.
 */
export function createMailStore(): Store {
  const base = {
    rows: new Map<number, Row>(),
    counts: null as Counts | null,
    loaded: { inbox: false, archive: false } as Record<Folder, boolean>,
    details: new Map<number, Message[]>(),
    search: null as { q: string; ids: number[] } | null,
  };
  let pending: Pending[] = [];
  let tracked: Tracked | null = null;
  let nextSeq = 1;
  let nextReq = 1;
  const latest = new Map<string, number>();
  const flying = new Map<string, number>();
  let folder: Folder = "inbox";
  let typed = "";
  let checked = new Set<number>();
  let openId: number | null = null;
  let changeError: string | null = null;
  let countsError: string | null = null;
  const listError: Record<Folder, string | null> = { inbox: null, archive: null };
  let searchError: { q: string; message: string } | null = null;
  let threadError: { id: number; message: string } | null = null;
  const listeners = new Set<() => void>();
  let snap!: Snapshot;

  const displayRows = (): Map<number, Row> => {
    const m = new Map(base.rows);
    for (const p of pending) applyOp(m, p.op);
    return m;
  };

  function listView(disp: Map<number, Row>): ListView {
    const inFolder = [...disp.values()].filter(r => r.folder === folder).sort(newestFirst);
    if (typed.trim() === "") {
      if (!base.loaded[folder]) {
        return { rows: [], fromSearch: false, state: listError[folder] ? "error" : "loading", error: listError[folder], resultsFor: null, searching: false };
      }
      return { rows: inFolder, fromSearch: false, state: "ready", error: null, resultsFor: null, searching: false };
    }
    if (searchError && searchError.q === typed) {
      return { rows: [], fromSearch: true, state: "error", error: searchError.message, resultsFor: null, searching: false };
    }
    if (base.search) {
      const found = base.search;
      const rows = found.ids.map(id => disp.get(id)).filter((r): r is Row => r !== undefined);
      return { rows, fromSearch: true, state: "ready", error: null, resultsFor: found.q, searching: found.q !== typed };
    }
    if (!base.loaded[folder]) {
      return { rows: [], fromSearch: false, state: "loading", error: null, resultsFor: null, searching: true };
    }
    return { rows: inFolder, fromSearch: false, state: "ready", error: null, resultsFor: null, searching: true };
  }

  function commit(): void {
    const disp = displayRows();
    const view = listView(disp);
    const visible = new Set(view.rows.map(r => r.id));
    for (const id of [...checked]) if (!visible.has(id)) checked.delete(id);
    const selected = view.rows.filter(r => checked.has(r.id));

    const failed = countsError ?? FOLDERS.map(f => (base.loaded[f] ? listError[f] : null)).find(m => m !== null) ?? null;
    const updating = [...flying].some(([k, n]) => n > 0 && k !== "search");

    const openRow = openId === null ? null : (disp.get(openId) ?? null);
    let openState: Snapshot["openState"] = "none";
    let openMessages: Message[] = [];
    let openError: string | null = null;
    if (openId !== null) {
      const cached = base.details.get(openId);
      if (cached) {
        openState = "ready";
        openMessages = cached;
      } else if (threadError && threadError.id === openId) {
        openState = "error";
        openError = threadError.message;
      } else {
        openState = "loading";
      }
    }

    const counts = base.counts ? shiftCounts(base.counts, base.rows, disp) : null;
    snap = {
      folder,
      typed,
      counts,
      rows: view.rows,
      rowsFromSearch: view.fromSearch,
      listState: view.state,
      listError: view.error,
      resultsFor: view.resultsFor,
      searching: view.searching,
      checked: [...checked],
      selectedCount: selected.length,
      enabled: {
        read: selected.some(r => r.unread),
        unread: selected.some(r => !r.unread),
        archive: selected.some(r => r.folder === "inbox"),
        inbox: selected.some(r => r.folder === "archive"),
      },
      statusText: failed !== null ? `can't update: ${failed}` : updating ? "updating" : "",
      statusRetry: failed !== null,
      lastChange: tracked ? tracked.label : null,
      changeError,
      openId,
      openRow,
      openState,
      openMessages,
      openError,
    };
    for (const l of listeners) l();
  }

  /** one read: only its latest answer for its key is applied */
  function request<T>(key: string, start: () => Promise<T>, onValue: (v: T) => void, onError: (m: string) => void): void {
    const id = nextReq++;
    latest.set(key, id);
    flying.set(key, (flying.get(key) ?? 0) + 1);
    const settle = () => flying.set(key, (flying.get(key) ?? 1) - 1);
    start().then(
      v => {
        settle();
        if (latest.get(key) === id) onValue(v);
        commit();
      },
      e => {
        settle();
        if (latest.get(key) === id) onError(messageOf(e));
        commit();
      },
    );
    commit();
  }

  function upsertRows(rows: Row[]): void {
    const next = new Map(base.rows);
    for (const r of rows) next.set(r.id, r);
    base.rows = next;
  }

  function applyList(f: Folder, rows: Row[]): void {
    const here = new Set(rows.map(r => r.id));
    const next = new Map(base.rows);
    for (const r of base.rows.values()) {
      if (r.folder === f && !here.has(r.id)) next.set(r.id, { ...r, folder: OTHER[f] });
    }
    for (const r of rows) next.set(r.id, r);
    base.rows = next;
    base.loaded[f] = true;
  }

  function refreshCounts(): void {
    countsError = null;
    request(
      "counts",
      () => api.fetchCounts(),
      c => {
        base.counts = c;
        countsError = null;
      },
      m => {
        countsError = m;
      },
    );
  }

  function refreshList(f: Folder): void {
    listError[f] = null;
    request(
      `list:${f}`,
      () => api.fetchThreads(f),
      rows => {
        applyList(f, rows);
        listError[f] = null;
      },
      m => {
        listError[f] = m;
      },
    );
  }

  function refreshSearch(): void {
    const q = typed;
    searchError = null;
    request(
      "search",
      () => api.searchThreads(q),
      rows => {
        if (typed !== q) return;
        upsertRows(rows);
        base.search = { q, ids: rows.map(r => r.id) };
        searchError = null;
      },
      m => {
        if (typed === q) searchError = { q, message: m };
      },
    );
  }

  function refreshThread(id: number): void {
    if (threadError && threadError.id === id) threadError = null;
    request(
      `thread:${id}`,
      () => api.fetchThread(id),
      d => {
        const { messages, ...row } = d;
        upsertRows([row]);
        base.details.set(id, messages);
        if (threadError && threadError.id === id) threadError = null;
      },
      m => {
        threadError = { id, message: m };
      },
    );
  }

  function refreshAll(): void {
    refreshCounts();
    for (const f of FOLDERS) if (base.loaded[f] || f === folder) refreshList(f);
    if (typed.trim() !== "") refreshSearch();
    if (openId !== null) refreshThread(openId);
  }

  /** a change was accepted: it joins base, in send order */
  function ack(seq: number): void {
    const p = pending.find(x => x.seq === seq);
    if (!p) return;
    p.acked = true;
    while (pending.length > 0 && pending[0].acked) {
      const head = pending.shift() as Pending;
      const next = new Map(base.rows);
      applyOp(next, head.op);
      if (base.counts) base.counts = shiftCounts(base.counts, base.rows, next);
      base.rows = next;
    }
    changeError = null;
    refreshAll();
    commit();
  }

  /** the server declined a change: it leaves the overlay, so its rows go back */
  function decline(seq: number, message: string): void {
    const i = pending.findIndex(x => x.seq === seq);
    if (i >= 0) pending.splice(i, 1);
    changeError = message;
    if (tracked && tracked.seq === seq) tracked = null;
    refreshAll();
    commit();
  }

  function send(op: Op, track?: { label: string; undo: Op }): void {
    const seq = nextSeq++;
    pending.push({ seq, op, acked: false });
    if (track) tracked = { seq, label: track.label, undo: track.undo };
    commit();
    const call = op.kind === "unread" ? api.setUnread(op.ids, op.unread) : api.moveThreads(op.ids, op.folder);
    call.then(
      () => ack(seq),
      e => decline(seq, messageOf(e)),
    );
  }

  const store: Store = {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    getSnapshot() {
      return snap;
    },

    start() {
      refreshCounts();
      refreshList(folder);
      const stop = api.watchMailbox(() => refreshAll());
      return () => {
        stop();
      };
    },

    setTyped(value) {
      typed = value;
      checked = new Set();
      if (value.trim() === "") {
        base.search = null;
        searchError = null;
        commit();
      } else {
        refreshSearch();
        commit();
      }
    },

    openFolder(f) {
      folder = f;
      typed = "";
      base.search = null;
      searchError = null;
      checked = new Set();
      refreshList(f);
      commit();
    },

    retry() {
      if (typed.trim() !== "") refreshSearch();
      else refreshList(folder);
      commit();
    },

    retryUpdate() {
      refreshAll();
      commit();
    },

    toggle(id) {
      if (checked.has(id)) checked.delete(id);
      else checked.add(id);
      commit();
    },

    bulk(kind) {
      const spec = BULK[kind];
      const picked = listView(displayRows()).rows.filter(r => checked.has(r.id) && spec.keep(r));
      const ids = picked.map(r => r.id);
      checked = new Set();
      if (ids.length === 0) {
        commit();
        return;
      }
      send(spec.run(ids), { label: `${ids.length} ${spec.says}`, undo: spec.back(ids) });
    },

    undo() {
      if (!tracked) return;
      const undo = tracked.undo;
      tracked = null;
      send(undo);
    },

    open(id) {
      openId = id;
      const row = displayRows().get(id);
      if (row && row.unread) send({ kind: "unread", ids: [id], unread: false });
      refreshThread(id);
      commit();
    },

    keepUnread() {
      if (openId === null) return;
      const id = openId;
      openId = null;
      send({ kind: "unread", ids: [id], unread: true });
    },

    archiveOpen() {
      if (openId === null) return;
      const id = openId;
      const row = displayRows().get(id);
      if (!row || row.folder !== "inbox") return;
      openId = null;
      send({ kind: "move", ids: [id], folder: "archive" }, { label: "1 archived", undo: { kind: "move", ids: [id], folder: "inbox" } });
    },

    retryThread() {
      if (openId !== null) refreshThread(openId);
      commit();
    },
  };

  commit();
  return store;
}
