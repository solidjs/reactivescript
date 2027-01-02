import {
  fetchCounts,
  fetchThread,
  fetchThreads,
  moveThreads,
  searchThreads,
  setUnread,
  watchMailbox,
} from "./api.js";
import type { Folder, Message, Row } from "./api.js";

export const FOLDERS: readonly Folder[] = ["inbox", "archive"];
const NAME: Record<Folder, string> = { inbox: "Inbox", archive: "Archive" };

export type Bulk = "mark-read" | "mark-unread" | "archive" | "to-inbox";
export const BULK_KINDS: readonly Bulk[] = ["mark-read", "mark-unread", "archive", "to-inbox"];

/** the fields a change sets on its threads */
type Patch = { unread?: boolean; folder?: Folder };
type Counts = { inbox: number; archive: number };
type Slot = { busy: boolean; ticket: number; error: string | undefined };
/** a change the app has made and not yet had declined; `accAt` is set once the server accepted it */
type Op = { seq: number; ids: number[]; patch: Patch; accAt: number | null };
type LastChange = { seq: number; label: string; ids: number[]; prior: Patch };
type Mirrored = { row: Row; ticket: number };

export type State = {
  folder: Folder;
  input: string;
  selected: ReadonlySet<number>;
  /** the latest server copy of every thread seen, with the ticket of the request that brought it */
  mirror: ReadonlyMap<number, Mirrored>;
  ops: readonly Op[];
  lists: Record<Folder, Slot & { loaded: boolean }>;
  counts: Slot & { data: Counts | undefined; dataAt: number };
  search: Slot & { answered: string | null; ids: number[] };
  thread: Slot & { id: number | null; messages: Message[] | undefined };
  changeError: string | undefined;
  changeErrorSeq: number;
  lastChange: LastChange | undefined;
};

type BulkSpec = { pick: (r: Row) => boolean; patch: Patch; prior: Patch; label: (n: number) => string };
const BULK: Record<Bulk, BulkSpec> = {
  "mark-read": { pick: r => r.unread, patch: { unread: false }, prior: { unread: true }, label: n => `${n} marked read` },
  "mark-unread": { pick: r => !r.unread, patch: { unread: true }, prior: { unread: false }, label: n => `${n} marked unread` },
  archive: { pick: r => r.folder === "inbox", patch: { folder: "archive" }, prior: { folder: "inbox" }, label: n => `${n} archived` },
  "to-inbox": { pick: r => r.folder === "archive", patch: { folder: "inbox" }, prior: { folder: "archive" }, label: n => `${n} moved to inbox` },
};

const idle = (): Slot => ({ busy: false, ticket: 0, error: undefined });
const noSearch = (ticket: number): State["search"] => ({ busy: false, ticket, error: undefined, answered: null, ids: [] });

const initial: State = {
  folder: "inbox",
  input: "",
  selected: new Set<number>(),
  mirror: new Map<number, Mirrored>(),
  ops: [],
  lists: { inbox: { ...idle(), loaded: false }, archive: { ...idle(), loaded: false } },
  counts: { ...idle(), data: undefined, dataAt: 0 },
  search: noSearch(0),
  thread: { ...idle(), id: null, messages: undefined },
  changeError: undefined,
  changeErrorSeq: 0,
  lastChange: undefined,
};

const msgOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** a thread as the user sees it: the server's copy with the changes still waiting laid on top */
function overlay(row: Row, ops: readonly Op[]): Row {
  let r = row;
  for (const op of ops) if (op.ids.includes(row.id)) r = { ...r, ...op.patch };
  return r;
}

export function viewOf(s: State, id: number): Row | undefined {
  const m = s.mirror.get(id);
  return m ? overlay(m.row, s.ops) : undefined;
}

const contrib = (row: Row, f: Folder): number => (row.folder === f && row.unread ? 1 : 0);
const newestFirst = (a: Row, b: Row): number => b.at - a.at;

/** the rows the list shows: the search results, or the open folder */
export function visibleRows(s: State): Row[] {
  if (s.input.trim() !== "") {
    if (s.search.answered === null || s.search.error !== undefined) return [];
    const rows: Row[] = [];
    for (const id of s.search.ids) {
      const r = viewOf(s, id);
      if (r) rows.push(r);
    }
    return rows;
  }
  if (!s.lists[s.folder].loaded) return [];
  const rows: Row[] = [];
  for (const { row } of s.mirror.values()) {
    const r = overlay(row, s.ops);
    if (r.folder === s.folder) rows.push(r);
  }
  return rows.sort(newestFirst);
}

export function checkedRows(s: State): Row[] {
  return visibleRows(s).filter(r => s.selected.has(r.id));
}

export function bulkIds(s: State, kind: Bulk): number[] {
  return checkedRows(s).filter(BULK[kind].pick).map(r => r.id);
}

/** the folder's unread count: the unread rows when its list is on screen, else the server's count with the changes laid on */
function folderCount(s: State, f: Folder): number | undefined {
  if (!s.counts.data) return undefined;
  if (s.input.trim() === "" && s.folder === f && s.lists[f].loaded) {
    return visibleRows(s).filter(r => r.unread).length;
  }
  let n = s.counts.data[f];
  const touched = new Set(s.ops.flatMap(op => op.ids));
  for (const id of touched) {
    const m = s.mirror.get(id);
    if (!m) continue;
    n += contrib(overlay(m.row, s.ops), f) - contrib(m.row, f);
  }
  return n;
}

export function folderLabel(s: State, f: Folder): string {
  const n = folderCount(s, f);
  return n === undefined ? NAME[f] : `${NAME[f]} (${n})`;
}

/** what the list area says instead of rows, and which retry it offers */
export function listNote(s: State): { text: string; retry: "list" | "search" | undefined } | undefined {
  if (s.input.trim() !== "") {
    if (s.search.error !== undefined) return { text: `error: ${s.search.error}`, retry: "search" };
    if (s.search.answered === null) return { text: "loading", retry: undefined };
    return undefined;
  }
  const l = s.lists[s.folder];
  if (l.loaded) return undefined;
  if (l.busy) return { text: "loading", retry: undefined };
  if (l.error !== undefined) return { text: `error: ${l.error}`, retry: "list" };
  return { text: "loading", retry: undefined };
}

export function statusOf(s: State): { text: string; retry: boolean } {
  let err: string | undefined = s.counts.error;
  for (const f of FOLDERS) if (err === undefined && s.lists[f].loaded) err = s.lists[f].error;
  if (err === undefined && s.thread.messages !== undefined) err = s.thread.error;
  if (err !== undefined) return { text: `can't update: ${err}`, retry: true };
  const hasData = s.counts.data !== undefined || FOLDERS.some(f => s.lists[f].loaded);
  const busy = s.counts.busy || FOLDERS.some(f => s.lists[f].busy);
  if ((hasData && busy) || (s.thread.messages !== undefined && s.thread.busy)) {
    return { text: "updating", retry: false };
  }
  return { text: "", retry: false };
}

/** drop changes the server has answered and that a read started after the answer has reflected; unselect rows that left the list */
function tidy(s: State): State {
  const ops = s.ops.filter(op => {
    const at = op.accAt;
    return at === null || !op.ids.every(id => (s.mirror.get(id)?.ticket ?? 0) > at);
  });
  const next = { ...s, ops };
  const shown = new Set(visibleRows(next).map(r => r.id));
  return { ...next, selected: new Set([...s.selected].filter(id => shown.has(id))) };
}

export type MailStore = ReturnType<typeof createMailStore>;

export function createMailStore() {
  let state: State = initial;
  let clock = 0;
  const listeners = new Set<() => void>();

  const getState = (): State => state;
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const set = (change: (s: State) => Partial<State>): void => {
    state = tidy({ ...state, ...change(state) });
    for (const l of listeners) l();
  };

  /** merge rows from a read that started at `ticket`; a row only changes for a newer read */
  const merge = (rows: Row[], ticket: number): void =>
    set(s => {
      const mirror = new Map(s.mirror);
      for (const row of rows) {
        const cur = mirror.get(row.id);
        if (!cur || cur.ticket < ticket) mirror.set(row.id, { row, ticket });
      }
      return { mirror };
    });

  const requestList = (f: Folder): void => {
    const t = ++clock;
    set(s => ({ lists: { ...s.lists, [f]: { ...s.lists[f], busy: true, ticket: t } } }));
    fetchThreads(f).then(
      rows => {
        merge(rows, t);
        set(s => ({
          lists: {
            ...s.lists,
            [f]: {
              ...s.lists[f],
              loaded: true,
              ...(s.lists[f].ticket === t ? { busy: false, error: undefined } : {}),
            },
          },
        }));
      },
      (e: unknown) =>
        set(s =>
          s.lists[f].ticket === t
            ? { lists: { ...s.lists, [f]: { ...s.lists[f], busy: false, error: msgOf(e) } } }
            : {},
        ),
    );
  };

  const requestCounts = (): void => {
    const t = ++clock;
    set(s => ({ counts: { ...s.counts, busy: true, ticket: t } }));
    fetchCounts().then(
      c =>
        set(s => ({
          counts: {
            ...s.counts,
            data: t > s.counts.dataAt ? c : s.counts.data,
            dataAt: Math.max(t, s.counts.dataAt),
            ...(s.counts.ticket === t ? { busy: false, error: undefined } : {}),
          },
        })),
      (e: unknown) =>
        set(s => (s.counts.ticket === t ? { counts: { ...s.counts, busy: false, error: msgOf(e) } } : {})),
    );
  };

  const requestSearch = (q: string): void => {
    const t = ++clock;
    set(s => ({ search: { ...s.search, busy: true, ticket: t, error: undefined } }));
    searchThreads(q).then(
      rows => {
        merge(rows, t);
        set(s =>
          s.search.ticket === t
            ? { search: { ...s.search, busy: false, error: undefined, answered: q, ids: rows.map(r => r.id) } }
            : {},
        );
      },
      (e: unknown) =>
        set(s =>
          s.search.ticket === t ? { search: { ...s.search, busy: false, error: msgOf(e) } } : {},
        ),
    );
  };

  const requestThread = (id: number): void => {
    const t = ++clock;
    set(s => ({ thread: { ...s.thread, busy: true, ticket: t, error: undefined } }));
    fetchThread(id).then(
      d => {
        const { messages, ...row } = d;
        merge([row], t);
        set(s =>
          s.thread.ticket === t ? { thread: { ...s.thread, busy: false, error: undefined, messages } } : {},
        );
      },
      (e: unknown) =>
        set(s =>
          s.thread.ticket === t ? { thread: { ...s.thread, busy: false, error: msgOf(e) } } : {},
        ),
    );
  };

  /** bring everything on screen up to date with the server */
  const refresh = (): void => {
    requestList("inbox");
    requestList("archive");
    requestCounts();
    if (state.input.trim() !== "") requestSearch(state.input);
    if (state.thread.id !== null) requestThread(state.thread.id);
  };

  const accept = (seq: number): void => {
    const at = ++clock;
    set(s => ({
      ops: s.ops.map(o => (o.seq === seq ? { ...o, accAt: at } : o)),
      changeError: s.changeErrorSeq < seq ? undefined : s.changeError,
    }));
    refresh();
  };

  const decline = (seq: number, message: string): void =>
    set(s => ({
      ops: s.ops.filter(o => o.seq !== seq),
      changeError: message,
      changeErrorSeq: seq,
      lastChange: s.lastChange?.seq === seq ? undefined : s.lastChange,
    }));

  const send = (ids: number[], patch: Patch): Promise<unknown> =>
    patch.folder !== undefined ? moveThreads(ids, patch.folder) : setUnread(ids, patch.unread === true);

  const change = (ids: number[], patch: Patch, last?: { label: string; prior: Patch }): void => {
    const seq = ++clock;
    set(s => ({
      ops: [...s.ops, { seq, ids, patch, accAt: null }],
      lastChange: last ? { seq, label: last.label, ids, prior: last.prior } : s.lastChange,
    }));
    send(ids, patch).then(
      () => accept(seq),
      (e: unknown) => decline(seq, msgOf(e)),
    );
  };

  const openThread = (id: number): void => {
    set(s => ({ thread: { ...s.thread, id, messages: undefined } }));
    requestThread(id);
  };

  const closeThread = (): void => {
    const t = ++clock;
    set(s => ({ thread: { ...s.thread, id: null, messages: undefined, busy: false, error: undefined, ticket: t } }));
  };

  return {
    subscribe,
    getState,

    start(): () => void {
      const stop = watchMailbox(() => refresh());
      refresh();
      return stop;
    },

    setInput(input: string): void {
      if (input.trim() === "") {
        const t = ++clock;
        set(() => ({ input, selected: new Set<number>(), search: noSearch(t) }));
        return;
      }
      set(() => ({ input, selected: new Set<number>() }));
      requestSearch(input);
    },

    openFolder(folder: Folder): void {
      const t = ++clock;
      set(() => ({ folder, input: "", selected: new Set<number>(), search: noSearch(t) }));
    },

    toggle(id: number): void {
      set(s => {
        const selected = new Set(s.selected);
        if (selected.has(id)) selected.delete(id);
        else selected.add(id);
        return { selected };
      });
    },

    openRow(id: number): void {
      const row = viewOf(state, id);
      if (row?.unread) change([id], { unread: false });
      openThread(id);
    },

    closeThread,

    keepUnread(): void {
      const id = state.thread.id;
      if (id === null) return;
      change([id], { unread: true });
      closeThread();
    },

    archiveOpen(): void {
      const id = state.thread.id;
      if (id === null || viewOf(state, id)?.folder !== "inbox") return;
      change([id], { folder: "archive" }, { label: "1 archived", prior: { folder: "inbox" } });
      closeThread();
    },

    bulk(kind: Bulk): void {
      const ids = bulkIds(state, kind);
      if (ids.length === 0) return;
      const spec = BULK[kind];
      set(() => ({ selected: new Set<number>() }));
      change(ids, spec.patch, { label: spec.label(ids.length), prior: spec.prior });
    },

    undo(): void {
      const lc = state.lastChange;
      if (!lc) return;
      set(() => ({ lastChange: undefined }));
      change(lc.ids, lc.prior);
    },

    retry: refresh,
    retryUpdate: refresh,

    retrySearch(): void {
      if (state.input.trim() !== "") requestSearch(state.input);
    },

    retryThread(): void {
      if (state.thread.id !== null) requestThread(state.thread.id);
    },
  };
}
