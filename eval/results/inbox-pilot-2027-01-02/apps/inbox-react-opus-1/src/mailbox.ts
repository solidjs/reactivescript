// The app's one copy of the mailbox, outside React.
//
// Every thread is held once, in `known`, as the server last described it. Folder lists, search results, counts and the
// open thread are all worked out from there, so they can't disagree about a thread.
//
// - A change goes into `log` and is laid over `known` until no change is waiting for the server. A declined change is
//   taken out of the log; the accepted ones are then written into `known`, and everything is read again.
// - An update (`batch`) reads everything loaded and is shown whole or not at all. It never overlaps a change: one that is
//   in the air when a change is made is dropped and asked again once the changes have settled.
// - A first load (a folder, a search, a thread) may overlap anything. `clock` orders requests and events, so that an
//   answer never overwrites something learned after it was asked for.
import { fetchCounts, fetchThread, fetchThreads, moveThreads, searchThreads, setUnread, watchMailbox } from "./api.js";
import type { Folder, Message, Row } from "./api.js";

type Counts = Record<Folder, number>;
type Change = { kind: "unread"; to: boolean } | { kind: "folder"; to: Folder };
type Logged = { seq: number; ids: number[]; change: Change; waiting: boolean };
type Known = { row: Row; asOf: number };
type Load = "no" | "loading" | "loaded" | { error: string };
type Part =
  | { kind: "list"; folder: Folder; rows?: Row[] }
  | { kind: "counts"; counts?: Counts }
  | { kind: "search"; q: string; rows?: Row[] }
  | { kind: "thread"; id: number; thread?: Row & { messages: Message[] } };
type Batch = { sentAt: number; parts: Part[]; landed: Set<Part> };

export type Action = "mark-read" | "mark-unread" | "archive" | "to-inbox";
export const ACTIONS: Record<Action, { change: Change; done: string }> = {
  "mark-read": { change: { kind: "unread", to: false }, done: "marked read" },
  "mark-unread": { change: { kind: "unread", to: true }, done: "marked unread" },
  archive: { change: { kind: "folder", to: "archive" }, done: "archived" },
  "to-inbox": { change: { kind: "folder", to: "inbox" }, done: "moved to inbox" },
};
const ACTION_NAMES = Object.keys(ACTIONS) as Action[];

export type View = {
  folder: Folder;
  query: string;
  counts: Counts | null;
  /** the rows on screen; null when there are none to show yet */
  rows: Row[] | null;
  /** the query `rows` answers; null when they are the folder's list */
  resultsFor: string | null;
  loading: boolean;
  searching: boolean;
  listError: string | null;
  checked: ReadonlySet<number>;
  enabled: Record<Action, boolean>;
  lastChange: string | null;
  changeError: string | null;
  updating: boolean;
  updateError: string | null;
  thread:
    | { state: "none" }
    | { state: "loading" }
    | { state: "error"; error: string }
    | { state: "open"; row: Row; messages: Message[] };
};

const other = (f: Folder): Folder => (f === "inbox" ? "archive" : "inbox");
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const applied = (row: Row, c: Change): Row => (c.kind === "unread" ? { ...row, unread: c.to } : { ...row, folder: c.to });
const changes = (row: Row, c: Change) => (c.kind === "unread" ? row.unread !== c.to : row.folder !== c.to);
const inverse = (c: Change): Change => (c.kind === "unread" ? { kind: "unread", to: !c.to } : { kind: "folder", to: other(c.to) });
const newestFirst = (rows: Row[]) => rows.sort((a, b) => b.at - a.at);

export class MailboxStore {
  private clock = 0;
  /** when the mailbox last changed, as far as the app knows: answers asked for before this may be out of date */
  private changedAt = 0;

  private known = new Map<number, Known>();
  private lists: Record<Folder, Load> = { inbox: "no", archive: "no" };
  private counts: Counts | null = null;
  private countsLoading = false;

  private log: Logged[] = [];
  /** the threads in the log as they were when `counts` was right */
  private before = new Map<number, Row>();

  private batch: Batch | null = null;
  private batchAgain = false;
  private updateOwed = false;
  private updateError: string | null = null;

  private folder: Folder = "inbox";
  private query = "";
  private search: { asked: number; load: Load; results: { q: string; ids: number[] } | null; failed: boolean } = {
    asked: 0, load: "no", results: null, failed: false,
  };
  private open: { id: number; asked: number; load: Load; messages: Message[] } | null = null;
  private checked: ReadonlySet<number> = new Set();
  private lastChange: { seq: number; ids: number[]; change: Change; text: string } | null = null;
  private changeError: { seq: number; message: string } | null = null;

  private listeners = new Set<() => void>();
  private view: View = this.look();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getView = () => this.view;

  /** Start following the mailbox. Returns what stops it. */
  start = () => {
    const unwatch = watchMailbox(() => {
      this.changedAt = ++this.clock;
      this.update();
      this.emit();
    });
    if (this.lists[this.folder] === "no") this.loadList(this.folder);
    if (this.counts) this.update();   // following again: something may have been missed
    else if (!this.countsLoading) this.loadCounts();
    this.emit();
    return unwatch;
  };

  // What the user does

  openFolder = (folder: Folder) => {
    this.folder = folder;
    this.checked = new Set();
    this.setQuery("");
    if (this.lists[folder] !== "loaded" && this.lists[folder] !== "loading") this.loadList(folder);
    this.emit();
  };

  type = (q: string) => {
    if (q === this.query) return;
    this.checked = new Set();
    this.setQuery(q);
    this.emit();
  };

  retryList = () => {
    if (this.query) this.loadSearch();
    else if (this.lists[this.folder] !== "loading") this.loadList(this.folder);
    this.emit();
  };

  retryUpdate = () => { this.update(); this.emit(); };

  check = (id: number, on: boolean) => {
    const checked = new Set(this.checked);
    if (on) checked.add(id); else checked.delete(id);
    this.checked = checked;
    this.emit();
  };

  act = (action: Action) => {
    const { change } = ACTIONS[action];
    const ids = (this.view.rows ?? []).filter(r => this.checked.has(r.id) && changes(r, change)).map(r => r.id);
    if (!ids.length) return;
    this.checked = new Set();
    this.sendUndoable(action, ids);
    this.emit();
  };

  undo = () => {
    const last = this.lastChange;
    if (!last) return;
    this.lastChange = null;
    this.send(last.ids, inverse(last.change));
    this.emit();
  };

  openThread = (id: number) => {
    const row = this.current().get(id);
    if (!row) return;
    if (this.open?.id !== id || typeof this.open.load === "object") this.loadThread(id);
    if (row.unread) this.send([id], { kind: "unread", to: false });
    this.emit();
  };

  retryThread = () => {
    if (this.open && typeof this.open.load === "object") this.loadThread(this.open.id);
    this.emit();
  };

  keepUnread = () => {
    if (!this.open) return;
    const { id } = this.open;
    this.open = null;
    this.send([id], { kind: "unread", to: true });
    this.emit();
  };

  archiveOpen = () => {
    if (!this.open) return;
    const { id } = this.open;
    this.open = null;
    this.sendUndoable("archive", [id]);
    this.emit();
  };

  // Changes

  private sendUndoable(action: Action, ids: number[]) {
    const { change, done } = ACTIONS[action];
    this.lastChange = { seq: this.send(ids, change), ids, change, text: `${ids.length} ${done}` };
  }

  private send(ids: number[], change: Change): number {
    if (this.batch) { this.batch = null; this.updateOwed = true; }
    for (const id of ids) {
      const k = this.known.get(id);
      if (k && !this.before.has(id)) this.before.set(id, k.row);
    }
    const entry: Logged = { seq: ++this.clock, ids, change, waiting: true };
    this.log.push(entry);
    const answer: Promise<unknown> = change.kind === "unread" ? setUnread(ids, change.to) : moveThreads(ids, change.to);
    answer.then(() => this.settle(entry, null), (e: unknown) => this.settle(entry, messageOf(e)));
    return entry.seq;
  }

  private settle(entry: Logged, error: string | null) {
    entry.waiting = false;
    if (error !== null) {
      this.log = this.log.filter(e => e !== entry);
      this.changeError = { seq: entry.seq, message: error };
      if (this.lastChange?.seq === entry.seq) this.lastChange = null;
    } else if (this.changeError && entry.seq > this.changeError.seq) {
      this.changeError = null;
    }
    // Accepted changes stay in the log while others wait: the server took them in the order they were sent, which the
    // log keeps and the answers don't.
    if (!this.waiting()) {
      const now = this.changedAt = ++this.clock;
      const rows = this.current();
      this.counts = this.currentCounts(rows);
      for (const { ids } of this.log) for (const id of ids) {
        const row = rows.get(id);
        if (row) this.known.set(id, { row, asOf: now });
      }
      this.log = [];
      this.before.clear();
      this.update();
    }
    this.emit();
  }

  private waiting() { return this.log.some(e => e.waiting); }

  // Updates

  /** Read everything loaded again, now or as soon as that can be done. */
  private update() {
    if (this.waiting()) { this.updateOwed = true; return; }
    if (this.batch) { this.batchAgain = true; return; }
    this.updateOwed = false;
    this.batchAgain = false;
    const parts: Part[] = [];
    for (const folder of ["inbox", "archive"] as const) if (this.lists[folder] === "loaded") parts.push({ kind: "list", folder });
    if (!this.countsLoading) parts.push({ kind: "counts" });
    if (this.search.load === "loaded") parts.push({ kind: "search", q: this.query });
    if (this.open?.load === "loaded") parts.push({ kind: "thread", id: this.open.id });
    if (!parts.length) return;
    const batch: Batch = this.batch = { sentAt: ++this.clock, parts, landed: new Set() };
    for (const part of parts) {
      this.readPart(part).then(
        () => {
          if (this.batch !== batch) return;
          batch.landed.add(part);
          this.emit();
        },
        (e: unknown) => {
          if (this.batch !== batch) return;
          if (this.wanted(part)) {
            this.updateError = messageOf(e);
            this.batch = null;
            if (this.batchAgain) this.update();
          } else batch.landed.add(part);
          this.emit();
        },
      );
    }
  }

  private async readPart(part: Part) {
    if (part.kind === "list") part.rows = await fetchThreads(part.folder);
    else if (part.kind === "counts") part.counts = await fetchCounts();
    else if (part.kind === "search") part.rows = await searchThreads(part.q);
    else part.thread = await fetchThread(part.id);
  }

  /** whether what this part reads is still loaded; an update doesn't wait for, or fail by, the others */
  private wanted(part: Part) {
    if (part.kind === "search") return this.search.load === "loaded" && this.query === part.q;
    if (part.kind === "thread") return this.open?.load === "loaded" && this.open.id === part.id;
    return true;
  }

  private finishBatch() {
    const batch = this.batch;
    if (!batch || batch.parts.some(p => this.wanted(p) && !batch.landed.has(p))) return;
    this.batch = null;
    const rows: Row[] = [];
    const lists: Folder[] = [];
    for (const part of batch.parts) {
      if (part.kind === "list" && part.rows) { lists.push(part.folder); rows.push(...part.rows); }
      if (part.kind === "counts" && part.counts) this.counts = part.counts;
      if (!this.wanted(part)) continue;
      if (part.kind === "search" && part.rows) {
        rows.push(...part.rows);
        this.search.results = { q: part.q, ids: part.rows.map(r => r.id) };
      }
      if (part.kind === "thread" && part.thread && this.open) {
        const { messages, ...row } = part.thread;
        rows.push(row);
        this.open.messages = messages;
      }
    }
    this.learn(rows, lists, batch.sentAt);
    if (this.counts) this.updateError = null;
    if (this.batchAgain) this.update();
  }

  /** Take in rows the server sent, `lists` being the folders they hold every thread of. */
  private learn(rows: Row[], lists: Folder[], sentAt: number) {
    const sent = new Set<number>();
    for (const row of rows) {
      sent.add(row.id);
      const k = this.known.get(row.id);
      if (!k || k.asOf <= sentAt) this.known.set(row.id, { row, asOf: sentAt });
    }
    for (const [id, { row, asOf }] of this.known) {
      if (sent.has(id) || asOf > sentAt || !lists.includes(row.folder)) continue;
      // It is no longer where it was. There are two folders, so it is in the other, unless that one was read too.
      if (lists.length === 2) this.known.delete(id);
      else this.known.set(id, { row: { ...row, folder: other(row.folder) }, asOf: sentAt });
    }
  }

  // First loads

  /** after a first load: read again if the mailbox changed since it was asked for */
  private catchUp(sentAt: number) { if (sentAt < this.changedAt) this.update(); }

  private loadList(folder: Folder) {
    const sentAt = ++this.clock;
    this.lists[folder] = "loading";
    fetchThreads(folder).then(
      rows => {
        this.lists[folder] = "loaded";
        this.learn(rows, [folder], sentAt);
        this.catchUp(sentAt);
        this.emit();
      },
      (e: unknown) => { this.lists[folder] = { error: messageOf(e) }; this.emit(); },
    );
  }

  private loadCounts() {
    const sentAt = ++this.clock;
    this.countsLoading = true;
    fetchCounts().then(
      counts => {
        this.countsLoading = false;
        this.counts = counts;
        this.catchUp(sentAt);
        this.emit();
      },
      (e: unknown) => { this.countsLoading = false; this.updateError = messageOf(e); this.emit(); },
    );
  }

  private setQuery(q: string) {
    this.query = q;
    if (q) this.loadSearch();
    else this.search = { asked: 0, load: "no", results: null, failed: false };
  }

  private loadSearch() {
    const sentAt = ++this.clock;
    const q = this.query;
    this.search = { ...this.search, asked: sentAt, load: "loading" };
    searchThreads(q).then(
      rows => {
        if (this.search.asked !== sentAt) return;
        this.search = { asked: sentAt, load: "loaded", results: { q, ids: rows.map(r => r.id) }, failed: false };
        this.learn(rows, [], sentAt);
        this.catchUp(sentAt);
        this.emit();
      },
      (e: unknown) => {
        if (this.search.asked !== sentAt) return;
        this.search = { asked: sentAt, load: { error: messageOf(e) }, results: null, failed: true };
        this.emit();
      },
    );
  }

  private loadThread(id: number) {
    const sentAt = ++this.clock;
    this.open = { id, asked: sentAt, load: "loading", messages: [] };
    fetchThread(id).then(
      ({ messages, ...row }) => {
        if (this.open?.asked !== sentAt) return;
        this.open = { ...this.open, load: "loaded", messages };
        this.learn([row], [], sentAt);
        this.catchUp(sentAt);
        this.emit();
      },
      (e: unknown) => {
        if (this.open?.asked !== sentAt) return;
        this.open = { ...this.open, load: { error: messageOf(e) } };
        this.emit();
      },
    );
  }

  // What is on screen

  /** the known threads with the log laid over them */
  private current(): Map<number, Row> {
    const rows = new Map<number, Row>();
    for (const [id, { row }] of this.known) rows.set(id, row);
    for (const { ids, change } of this.log) for (const id of ids) {
      const row = rows.get(id);
      if (row) rows.set(id, applied(row, change));
    }
    return rows;
  }

  private currentCounts(rows: Map<number, Row>): Counts | null {
    if (!this.counts) return null;
    const count = (folder: Folder, server: number) => {
      const has = (r: Row | undefined) => (r && r.unread && r.folder === folder ? 1 : 0);
      let n = 0;
      if (this.lists[folder] === "loaded") { for (const r of rows.values()) n += has(r); return n; }
      n = server;
      for (const [id, was] of this.before) n += has(rows.get(id)) - has(was);
      return Math.max(0, n);
    };
    return { inbox: count("inbox", this.counts.inbox), archive: count("archive", this.counts.archive) };
  }

  private look(): View {
    const all = this.current();
    const { search, folder, query, open } = this;
    const list = this.lists[folder];

    let rows: Row[] | null = null;
    if (search.results) rows = newestFirst(search.results.ids.flatMap(id => all.get(id) ?? []));
    else if (!search.failed && list === "loaded") rows = newestFirst([...all.values()].filter(r => r.folder === folder));
    const load = query ? search.load : list;
    const listError = typeof load === "object" ? load.error : null;

    // a row that isn't on screen isn't checked, and won't be when it comes back
    const shown = new Set(rows?.map(r => r.id));
    if ([...this.checked].some(id => !shown.has(id))) this.checked = new Set([...this.checked].filter(id => shown.has(id)));
    const picked = rows?.filter(r => this.checked.has(r.id)) ?? [];

    const openRow = open && all.get(open.id);
    let thread: View["thread"] = { state: "none" };
    if (open && typeof open.load === "object") thread = { state: "error", error: open.load.error };
    else if (open?.load === "loaded" && openRow) thread = { state: "open", row: openRow, messages: open.messages };
    else if (open) thread = { state: "loading" };

    return {
      folder, query, rows, listError, thread,
      counts: this.currentCounts(all),
      resultsFor: search.results?.q ?? null,
      loading: !rows && listError === null,
      searching: search.load === "loading",
      checked: this.checked,
      enabled: Object.fromEntries(
        ACTION_NAMES.map(a => [a, picked.some(r => changes(r, ACTIONS[a].change))]),
      ) as Record<Action, boolean>,
      lastChange: this.lastChange?.text ?? null,
      changeError: this.changeError?.message ?? null,
      updating: this.batch !== null || this.updateOwed || this.countsLoading,
      updateError: this.updateError,
    };
  }

  private emit() {
    this.finishBatch();
    this.view = this.look();
    for (const l of this.listeners) l();
  }
}
