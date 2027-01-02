// The one copy of the mailbox that every part of the screen is drawn from.
//
// - `known` holds each thread once, as the server last told us. Lists, search results and the open thread only refer to
//   it, so they can't disagree.
// - `changes` holds the user's changes the server hasn't settled, in the order sent. They are laid over `known` when a
//   snapshot is made, so a read that lands meanwhile can't hide them, and a declined one goes back by being dropped.
// - Reads the user asks for (open a folder, search, open a thread) go out at once. Bringing the screen up to date is one
//   batch of reads, adopted together, and sent only while no change is waiting.
import { fetchCounts, fetchThread, fetchThreads, moveThreads, searchThreads, setUnread, watchMailbox } from "./api.js";
import type { Folder, Message, Row } from "./api.js";

type Edit = { kind: "unread"; to: boolean } | { kind: "folder"; to: Folder };
type Change = { seq: number; era: number; ids: number[]; edit: Edit; accepted: boolean };
type Known = { row: Row; era: number; seq: number };
type Counts = Record<Folder, number>;
/** A read in the air. `settled`: changes accepted since it was sent, which its answer may or may not include. */
type Read = { seq: number; era: number; settled: Change[]; overlapsChange: boolean };
type Search = {
  q: string;
  results: { q: string; ids: number[]; seq: number } | null;
  /** the newest search still in the air */
  asking: Read | null;
  error: string | null;
  /** nothing has been found yet, so the folder's rows are still on screen */
  overFolder: boolean;
};
type Open = { id: number; messages: Message[] | null; seq: number; asking: Read | null; error: string | null };

export type Action = "mark-read" | "mark-unread" | "archive" | "to-inbox";
export type Snapshot = {
  folder: Folder;
  counts: Counts | null;
  query: string;
  searching: boolean;
  /** the query the rows answer; null when they are the folder's */
  resultsFor: string | null;
  /** null while there are none to show */
  rows: Row[] | null;
  rowsError: string | null;
  checked: ReadonlySet<number>;
  targets: Record<Action, number[]>;
  updating: boolean;
  updateError: string | null;
  changeError: string | null;
  lastChange: string | null;
  open: { id: number; row: Row; messages: Message[] | null; error: string | null } | null;
};

const EDITS: Record<Action, { edit: Edit; done: string }> = {
  "mark-read": { edit: { kind: "unread", to: false }, done: "marked read" },
  "mark-unread": { edit: { kind: "unread", to: true }, done: "marked unread" },
  archive: { edit: { kind: "folder", to: "archive" }, done: "archived" },
  "to-inbox": { edit: { kind: "folder", to: "inbox" }, done: "moved to inbox" },
};
const FOLDERS: Folder[] = ["inbox", "archive"];

const other = (f: Folder): Folder => (f === "inbox" ? "archive" : "inbox");
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const wouldChange = (row: Row, edit: Edit) => (edit.kind === "unread" ? row.unread !== edit.to : row.folder !== edit.to);
const edited = (row: Row, edit: Edit): Row => {
  if (!wouldChange(row, edit)) return row;
  return edit.kind === "unread" ? { ...row, unread: edit.to } : { ...row, folder: edit.to };
};
const opposite = (edit: Edit): Edit =>
  edit.kind === "unread" ? { kind: "unread", to: !edit.to } : { kind: "folder", to: other(edit.to) };
const withChanges = (row: Row, changes: Change[]) =>
  changes.reduce((r, c) => (c.ids.includes(row.id) ? edited(r, c.edit) : r), row);
const sameRow = (a: Row, b: Row) =>
  a.from === b.from && a.subject === b.subject && a.at === b.at && a.unread === b.unread && a.folder === b.folder;
const unreadIn = (row: Row, f: Folder) => (row.unread && row.folder === f ? 1 : 0);

export class Mailbox {
  private known = new Map<number, Known>();
  private counts: { n: Counts; era: number } | null = null;
  /** folders whose every thread is in `known`, and when they were asked */
  private loaded: Partial<Record<Folder, { era: number }>> = {};
  private listAsking: Partial<Record<Folder, Read>> = {};
  private listError: Partial<Record<Folder, string>> = {};
  private countsAsking = false;

  private folder: Folder = "inbox";
  private search: Search | null = null;
  private open: Open | null = null;
  private checked = new Set<number>();

  private changes: Change[] = [];
  private changeError: { seq: number; message: string } | null = null;
  private lastChange: { change: Change; text: string } | null = null;

  private seq = 0;
  /** goes up each time what we have read may have become wrong */
  private era = 0;
  private reads = new Set<Read>();
  private outdated = false;
  private updating = false;
  private updateError: string | null = null;

  private started = false;
  private listeners = new Set<() => void>();
  private snapshot: Snapshot;

  constructor() {
    this.snapshot = this.draw();
  }

  // For React

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getSnapshot = () => this.snapshot;

  start = () => {
    const stop = watchMailbox(() => {
      this.distrust();
      this.emit();
    });
    if (!this.started) {
      this.started = true;
      this.askCounts();
      this.askList(this.folder);
      this.emit();
    }
    return stop;
  };

  // What the user does

  openFolder = (f: Folder) => {
    this.folder = f;
    this.search = null;
    this.checked.clear();
    const have = this.loaded[f];
    const shown = this.snapshot.folder === f;
    if (have && !shown && have.era < this.era) delete this.loaded[f];
    if (!this.loaded[f]) this.askList(f);
    this.emit();
  };

  setQuery = (q: string) => {
    if (q === (this.search?.q ?? "")) return;
    this.checked.clear();
    if (q === "") this.search = null;
    else {
      const was = this.search;
      this.search = { q, results: was?.results ?? null, asking: null, error: null, overFolder: was?.overFolder ?? true };
      this.askSearch(this.search);
    }
    this.emit();
  };

  retryRows = () => {
    if (!this.search) this.askList(this.folder);
    else if (!this.search.asking) this.askSearch(this.search);
    this.emit();
  };

  retryUpdate = () => {
    if (!this.updating) this.outdated = true;
    this.emit();
  };

  check = (id: number, on: boolean) => {
    if (on) this.checked.add(id);
    else this.checked.delete(id);
    this.emit();
  };

  act = (action: Action) => {
    const ids = this.snapshot.targets[action];
    if (!ids.length) return;
    this.checked.clear();
    this.changeFromButton(ids, action);
    this.emit();
  };

  undo = () => {
    if (!this.lastChange) return;
    const { ids, edit } = this.lastChange.change;
    this.lastChange = null;
    this.send(ids, opposite(edit));
    this.emit();
  };

  openThread = (id: number) => {
    const row = this.view(id);
    if (!row) return;
    if (this.open?.id !== id) this.open = { id, messages: null, seq: 0, asking: null, error: null };
    if (!this.open.messages) this.askThread(this.open);
    if (row.unread) this.send([id], { kind: "unread", to: false });
    this.emit();
  };

  retryThread = () => {
    if (this.open) this.askThread(this.open);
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
    if (this.view(id)?.folder !== "inbox") return;
    this.open = null;
    this.changeFromButton([id], "archive");
    this.emit();
  };

  /** everything read so far may be wrong */
  private distrust() {
    this.era++;
    this.outdated = true;
  }

  // Changes

  private changeFromButton(ids: number[], action: Action) {
    const { edit, done } = EDITS[action];
    this.lastChange = { change: this.send(ids, edit), text: `${ids.length} ${done}` };
  }

  private send(ids: number[], edit: Edit): Change {
    // A thread that wasn't part of the last update may have changed since we saw it, so what we show now is a guess.
    const { counts } = this;
    if (counts && ids.some(id => (this.known.get(id)?.era ?? -1) < counts.era)) this.distrust();
    const change: Change = { seq: ++this.seq, era: this.era, ids, edit, accepted: false };
    this.changes.push(change);
    for (const r of this.reads) r.overlapsChange = true;
    const answer = edit.kind === "unread" ? setUnread(ids, edit.to) : moveThreads(ids, edit.to);
    answer.then(() => this.accepted(change), (e: unknown) => this.declined(change, messageOf(e)));
    return change;
  }

  private accepted(change: Change) {
    change.accepted = true;
    if (this.changeError && this.changeError.seq < change.seq) this.changeError = null;
    this.settle();
    this.emit();
  }

  private declined(change: Change, message: string) {
    this.changes = this.changes.filter(c => c !== change);
    if (!this.changeError || this.changeError.seq < change.seq) this.changeError = { seq: change.seq, message };
    if (this.lastChange?.change === change) this.lastChange = null;
    this.settle();
    this.emit();
  }

  /** make the accepted changes that no earlier one still waits before part of what we know */
  private settle() {
    // Answers come in any order, but the server applied the changes in the order sent: so do we.
    while (this.changes[0]?.accepted) {
      const c = this.changes.shift()!;
      for (const id of c.ids) {
        const k = this.known.get(id);
        if (k) this.learn(edited(k.row, c.edit), k);
      }
      for (const r of this.reads) r.settled.push(c);
    }
  }

  // Reads

  private begin(): Read {
    const read: Read = { seq: ++this.seq, era: this.era, settled: [], overlapsChange: this.changes.length > 0 };
    this.reads.add(read);
    return read;
  }

  /** a read the user is waiting for */
  private ask<T>(promise: Promise<T>, land: (value: T, read: Read) => void, fail: (message: string, read: Read) => void) {
    const read = this.begin();
    const done = (then: () => void) => {
      this.reads.delete(read);
      then();
      this.emit();
    };
    promise.then(
      value => done(() => {
        land(value, read);
        // Something changed on the server since it was sent, or while a change laid over it was waiting: it may be wrong.
        if (read.era < this.era || read.settled.some(c => c.era < this.era)) this.distrust();
      }),
      (e: unknown) => done(() => fail(messageOf(e), read)),
    );
    return read;
  }

  private askCounts() {
    this.countsAsking = true;
    this.ask(
      fetchCounts(),
      (n, read) => { this.countsAsking = false; this.adoptCounts(n, read); },
      message => { this.countsAsking = false; this.updateError = message; },
    );
  }

  private askList(f: Folder) {
    if (this.listAsking[f]) return;
    delete this.listError[f];
    this.listAsking[f] = this.ask(
      fetchThreads(f),
      (rows, read) => { delete this.listAsking[f]; this.adoptList(f, rows, read); },
      message => { delete this.listAsking[f]; if (!this.loaded[f]) this.listError[f] = message; },
    );
  }

  private askSearch(search: Search) {
    search.error = null;
    search.asking = this.ask(
      searchThreads(search.q),
      (rows, read) => {
        if (this.search !== search || search.asking !== read) return;
        search.asking = null;
        search.overFolder = false;
        this.adoptResults(search, search.q, rows, read);
      },
      (message, read) => {
        if (this.search !== search || search.asking !== read) return;
        search.asking = null;
        search.overFolder = false;
        search.results = null;
        search.error = message;
      },
    );
  }

  private askThread(open: Open) {
    if (open.asking) return;
    open.error = null;
    open.asking = this.ask(
      fetchThread(open.id),
      (thread, read) => { open.asking = null; if (this.open === open) this.adoptThread(open, thread, read); },
      message => { open.asking = null; open.error = message; },
    );
  }

  /** ask again for everything on screen, and show it all at once when it is here */
  private update() {
    this.outdated = false;
    const parts: Promise<{ read: Read; adopt: () => void } | { read: Read; error: string }>[] = [];
    const part = <T>(promise: Promise<T>, adopt: (value: T, read: Read) => void) => {
      const read = this.begin();
      parts.push(promise.then(
        value => ({ read, adopt: () => adopt(value, read) }),
        (e: unknown) => ({ read, error: messageOf(e) }),
      ));
    };
    // What the user is waiting for is already in the air: if it turns out too old, it marks the screen outdated again.
    const { folder: f, search, open } = this;
    if (this.loaded[f]) part(fetchThreads(f), (rows, read) => this.adoptList(f, rows, read));
    if (search?.results) {
      const { q } = search.results;
      part(searchThreads(q), (rows, read) => {
        const now = this.search;
        if (now?.results?.q === q && now.results.seq < read.seq) this.adoptResults(now, q, rows, read);
      });
    }
    if (open?.messages) {
      part(fetchThread(open.id), (thread, read) => {
        if (this.open === open && open.seq < read.seq) this.adoptThread(open, thread, read);
      });
    }
    const withCounts = !this.countsAsking;
    if (withCounts) part(fetchCounts(), (n, read) => this.adoptCounts(n, read));   // last: the lists know better
    if (!parts.length) return;

    this.updating = true;
    void Promise.all(parts).then(results => {
      this.updating = false;
      if (withCounts) this.updateError = null;   // else the counts, asked apart, may have failed
      for (const r of results) {
        this.reads.delete(r.read);
        if ("adopt" in r) r.adopt();
        else this.updateError ??= r.error;
      }
      this.emit();
    });
  }

  // What a read tells us

  /** the thread as a read has it, unless a newer read already told us */
  private learn(row: Row, from: { era: number; seq: number }) {
    const old = this.known.get(row.id);
    if (old && old.seq > from.seq) return;
    if (old && this.counts && old.era >= this.counts.era) {
      const { n } = this.counts;
      for (const f of FOLDERS) n[f] = Math.max(0, n[f] + unreadIn(row, f) - unreadIn(old.row, f));
    }
    this.known.set(row.id, { row: old && sameRow(old.row, row) ? old.row : row, era: from.era, seq: from.seq });
  }

  private learnFrom(read: Read, { id, from, subject, at, unread, folder }: Row) {
    this.learn(withChanges({ id, from, subject, at, unread, folder }, read.settled), read);
  }

  private adoptList(f: Folder, rows: Row[], read: Read) {
    const here = new Set(rows.map(r => r.id));
    for (const k of [...this.known.values()]) {
      // No longer in this folder, so in the other. The read says nothing else about it: it is as old as it was.
      if (k.row.folder === f && !here.has(k.row.id) && k.seq < read.seq) {
        this.learn(withChanges({ ...k.row, folder: other(f) }, read.settled), { era: k.era, seq: read.seq });
      }
    }
    for (const r of rows) this.learnFrom(read, r);
    this.loaded[f] = { era: Math.max(read.era, this.loaded[f]?.era ?? 0) };
    delete this.listError[f];
    this.recount(f);
  }

  private adoptResults(search: Search, q: string, rows: Row[], read: Read) {
    for (const r of rows) this.learnFrom(read, r);
    search.results = { q, ids: rows.map(r => r.id), seq: read.seq };
  }

  private adoptThread(open: Open, thread: Row & { messages: Message[] }, read: Read) {
    this.learnFrom(read, thread);
    open.messages = thread.messages;
    open.seq = read.seq;
    open.error = null;
  }

  private adoptCounts(n: Counts, read: Read) {
    if (read.overlapsChange) {
      // No telling whether these include the change. Ask again once it is settled; until then the ones we have are better.
      this.outdated = true;
      if (this.counts) return;
    }
    this.counts = { n: { inbox: n.inbox, archive: n.archive }, era: read.era };
    for (const f of FOLDERS) if ((this.loaded[f]?.era ?? -1) >= read.era) this.recount(f);
  }

  private recount(f: Folder) {
    if (!this.counts) return;
    let n = 0;
    for (const k of this.known.values()) n += unreadIn(k.row, f);
    this.counts.n[f] = n;
  }

  // What is on screen

  private view(id: number): Row | undefined {
    const k = this.known.get(id);
    return k && withChanges(k.row, this.changes);
  }

  private listRows(f: Folder): Row[] | null {
    if (!this.loaded[f]) return null;
    const touched = new Set(this.changes.flatMap(c => c.ids));
    const rows: Row[] = [];
    for (const k of this.known.values()) {
      const row = touched.has(k.row.id) ? withChanges(k.row, this.changes) : k.row;
      if (row.folder === f) rows.push(row);
    }
    return rows.sort((a, b) => b.at - a.at);
  }

  private shownCounts(list: Row[] | null): Counts | null {
    if (!this.counts) return null;
    const n = { ...this.counts.n };
    for (const id of new Set(this.changes.flatMap(c => c.ids))) {
      const before = this.known.get(id)?.row, after = this.view(id);
      if (before && after) for (const f of FOLDERS) n[f] += unreadIn(after, f) - unreadIn(before, f);
    }
    for (const f of FOLDERS) n[f] = Math.max(0, n[f]);
    if (list) n[this.folder] = list.filter(r => r.unread).length;
    return n;
  }

  private draw(): Snapshot {
    const { search, open } = this;
    const list = this.listRows(this.folder);
    let rows = list, rowsError = this.listError[this.folder] ?? null;
    if (search && !search.overFolder) {
      rows = search.results && search.results.ids.flatMap(id => this.view(id) ?? []).sort((a, b) => b.at - a.at);
    }
    if (search) rowsError = search.error;

    // A row that leaves the screen doesn't come back checked.
    const shown = rows ?? [];
    const checkedRows = shown.filter(r => this.checked.has(r.id));
    if (checkedRows.length !== this.checked.size) this.checked = new Set(checkedRows.map(r => r.id));
    const targets = (a: Action) => checkedRows.filter(r => wouldChange(r, EDITS[a].edit)).map(r => r.id);

    const openRow = open && this.view(open.id);
    return {
      folder: this.folder,
      counts: this.shownCounts(list),
      query: search?.q ?? "",
      searching: !!search?.asking,
      resultsFor: search?.results?.q ?? null,
      rows,
      rowsError,
      checked: new Set(this.checked),
      targets: {
        "mark-read": targets("mark-read"), "mark-unread": targets("mark-unread"),
        archive: targets("archive"), "to-inbox": targets("to-inbox"),
      },
      updating: this.updating || this.outdated,
      updateError: this.updateError,
      changeError: this.changeError?.message ?? null,
      lastChange: this.lastChange?.text ?? null,
      open: open && openRow ? { id: open.id, row: openRow, messages: open.messages, error: open.error } : null,
    };
  }

  private emit() {
    if (this.outdated && !this.updating && !this.changes.length) this.update();
    this.snapshot = this.draw();
    for (const l of [...this.listeners]) l();
  }
}
