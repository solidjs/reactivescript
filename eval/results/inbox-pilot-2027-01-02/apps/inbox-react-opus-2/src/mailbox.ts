import {
  fetchCounts, fetchThread, fetchThreads, moveThreads, searchThreads, setUnread, watchMailbox,
  type Folder, type Message, type Row,
} from "./api";

/*
 * The mailbox as this app knows it, kept outside React.
 *
 * - `known` holds one copy of each thread, as the server last told it. Every place reads from it, so they agree.
 * - `ops` holds the changes the server hasn't settled, in the order they were sent. They are laid over `known` to get
 *   what is on screen, so a declined change goes back by leaving `ops`. An accepted one is folded into `known` once
 *   every change sent before it is settled, because the server handles them in that order.
 * - Each thing read from the server is a `Read`. When the mailbox changes elsewhere, reads go stale, and are asked again
 *   once no change is waiting: until then, an answer couldn't tell what came before our change from what came after.
 */

type Patch = { unread: boolean } | { folder: Folder };
type Op = { sent: number; ids: number[]; patch: Patch; accepted: boolean };
type Read = {
  /** asks the server, and gives what to do with the answer; `start` is when it was asked */
  ask: () => Promise<(start: number) => void>;
  /** when the request in the air was sent */
  start: number | null;
  loaded: boolean;
  /** the server has something newer than what was last asked for */
  stale: boolean;
  error: string | null;
};

export type BulkAction = "mark-read" | "mark-unread" | "archive" | "to-inbox";
const ACTIONS: Record<BulkAction, { patch: Patch; done: string }> = {
  "mark-read": { patch: { unread: false }, done: "marked read" },
  "mark-unread": { patch: { unread: true }, done: "marked unread" },
  archive: { patch: { folder: "archive" }, done: "archived" },
  "to-inbox": { patch: { folder: "inbox" }, done: "moved to inbox" },
};

export type View = {
  folder: Folder;
  query: string;
  unread: Record<Folder, number | null>;
  /** null until there is a list to show */
  rows: Row[] | null;
  listError: string | null;
  searching: boolean;
  resultsFor: string | null;
  checked: ReadonlySet<number>;
  can: Record<BulkAction, boolean>;
  updating: boolean;
  updateError: string | null;
  changeError: string | null;
  lastChange: string | null;
  open: { row: Row; messages: Message[] | null; error: string | null } | null;
};

const other = (f: Folder): Folder => (f === "inbox" ? "archive" : "inbox");
const inverse = (p: Patch): Patch => ("unread" in p ? { unread: !p.unread } : { folder: other(p.folder) });
const changes = (r: Row, p: Patch) => ("unread" in p ? r.unread !== p.unread : r.folder !== p.folder);
const patched = (r: Row, p: Patch): Row => (changes(r, p) ? { ...r, ...p } : r);
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const newRead = (ask: Read["ask"]): Read => ({ ask, start: null, loaded: false, stale: false, error: null });

export class MailboxStore {
  /** orders everything sent and answered */
  private clock = 0;

  private known = new Map<number, { row: Row; asOf: number }>();
  private ops: Op[] = [];
  /** accepted changes that a request still in the air may not have seen */
  private folded: { op: Op; at: number }[] = [];
  private lastAccepted = 0;

  private counts: Record<Folder, number> | null = null;
  /** the threads changed here since `counts`, as `counts` counted them */
  private counted = new Map<number, Row>();

  private countsRead = newRead(() => fetchCounts().then(c => start => this.tookCounts(c, start)));
  private lists: Record<Folder, Read> = { inbox: this.listRead("inbox"), archive: this.listRead("archive") };
  private searchRead: Read | null = null;
  private found: { query: string; ids: number[] } | null = null;
  private threadRead: Read | null = null;
  private messages: Message[] | null = null;

  private folder: Folder = "inbox";
  private query = "";
  private openId: number | null = null;
  private checked: ReadonlySet<number> = new Set();
  private changeError: { message: string; at: number } | null = null;
  private lastChange: { op: Op; text: string } | null = null;

  private listeners = new Set<() => void>();
  private view: View = this.look();

  // For React

  getView = () => this.view;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  start = () => {
    const stop = watchMailbox(this.changedElsewhere);
    this.ensure(this.countsRead);
    this.ensure(this.lists[this.folder]);
    this.emit();
    return stop;
  };

  // What the user does

  openFolder = (folder: Folder) => {
    this.folder = folder;
    this.ensure(this.lists[folder]);
    this.search("");
  };

  search = (query: string) => {
    this.query = query;
    this.checked = new Set();
    if (query === "") {
      this.searchRead = null;
      this.found = null;
    } else {
      this.searchRead = newRead(() => searchThreads(query).then(rows => start => {
        for (const r of rows) this.learn(r, start);
        this.found = { query, ids: rows.map(r => r.id) };
      }));
      this.load(this.searchRead);
    }
    this.emit();
  };

  retryList = () => {
    this.ensure(this.searchRead ?? this.lists[this.folder]);
    this.emit();
  };

  check = (id: number, on: boolean) => {
    const next = new Set(this.checked);
    if (on) next.add(id); else next.delete(id);
    this.checked = next;
    this.emit();
  };

  changeChecked = (action: BulkAction) => {
    const { patch } = ACTIONS[action];
    const ids = (this.view.rows ?? []).filter(r => this.checked.has(r.id) && changes(r, patch)).map(r => r.id);
    if (!ids.length) return;
    this.checked = new Set();
    this.changeWithUndo(action, ids);
    this.emit();
  };

  undo = () => {
    if (!this.lastChange) return;
    const { ids, patch } = this.lastChange.op;
    this.lastChange = null;
    this.send(ids, inverse(patch));
    this.emit();
  };

  open = (id: number) => {
    if (this.shown(id)?.unread) this.send([id], { unread: false });
    if (this.openId !== id || !this.threadRead) {
      this.openId = id;
      this.messages = null;
      this.threadRead = newRead(() => fetchThread(id).then(({ messages, ...row }) => start => {
        this.learn(row, start);
        this.messages = messages;
      }));
    }
    this.ensure(this.threadRead);
    this.emit();
  };

  retryThread = () => {
    if (this.threadRead) this.ensure(this.threadRead);
    this.emit();
  };

  keepUnread = () => {
    const id = this.openId;
    if (id === null) return;
    if (!this.shown(id)?.unread) this.send([id], { unread: true });
    this.close();
    this.emit();
  };

  archiveOpen = () => {
    const id = this.openId;
    if (id === null || this.shown(id)?.folder !== "inbox") return;
    this.changeWithUndo("archive", [id]);
    this.close();
    this.emit();
  };

  retryUpdate = () => {
    for (const r of this.reads()) if (this.updateFailed(r)) r.stale = true;
    this.catchUp();
    this.emit();
  };

  // Reading

  private listRead(folder: Folder) {
    return newRead(() => fetchThreads(folder).then(rows => start => this.tookList(folder, rows, start)));
  }

  /** everything that is kept up to date */
  private reads(): Read[] {
    return [this.lists.inbox, this.lists.archive, this.searchRead, this.threadRead, this.countsRead].filter(r => r !== null);
  }

  /** a failure that `status` tells about; the others show in place of what they failed to load */
  private updateFailed(r: Read) { return r.error !== null && (r.loaded || r === this.countsRead); }

  private ensure(r: Read) { if (!r.loaded && r.start === null) this.load(r); }

  private load(r: Read) {
    const start = ++this.clock;
    r.start = start;
    r.stale = false;
    const answered = (then: () => void) => {
      r.start = null;
      if (!this.reads().includes(r)) return;   // the search changed, or another thread was opened
      then();
      this.catchUp();
      this.emit();
    };
    r.ask().then(
      take => answered(() => { r.error = null; r.loaded = true; take(start); }),
      e => answered(() => {
        r.error = messageOf(e);
        if (r.loaded) return;
        if (r !== this.countsRead) r.stale = false;   // its own retry asks again
        if (r === this.searchRead) this.found = null;
      }),
    );
  }

  private changedElsewhere = () => {
    for (const r of this.reads()) if (r.loaded || r.start !== null || r === this.countsRead) r.stale = true;
    this.catchUp();
    this.emit();
  };

  /** ask again for what is stale. A request in the air is let land first, so a burst of changes asks at most twice. */
  private catchUp() {
    if (this.ops.length) return;
    for (const r of this.reads()) if (r.stale && r.start === null) this.load(r);
  }

  /** take in a thread as a request sent at `start` found it */
  private learn(row: Row, start: number) {
    const k = this.known.get(row.id);
    if (k && k.asOf > start) return;
    for (const { op, at } of this.folded) if (at > start && op.ids.includes(row.id)) row = patched(row, op.patch);
    this.known.set(row.id, { row, asOf: start });
  }

  private tookList(folder: Folder, rows: Row[], start: number) {
    const ids = new Set(rows.map(r => r.id));
    for (const r of rows) this.learn(r, start);
    // the list is the whole folder, so a thread that isn't in it any more is in the other one
    for (const { row } of [...this.known.values()])
      if (row.folder === folder && !ids.has(row.id)) this.learn({ ...row, folder: other(folder) }, start);
  }

  private tookCounts(counts: Record<Folder, number>, start: number) {
    const settledMeanwhile = this.lastAccepted > start;
    if (!this.ops.length && !settledMeanwhile) {
      this.counts = counts;
      this.counted.clear();
      return;
    }
    // A number doesn't tell if it includes a change that was under way, so ask again when there is none. The first
    // numbers are shown meanwhile, as if the server hadn't got to the changes still waiting.
    if (!this.counts && !settledMeanwhile) this.counts = counts;
    this.countsRead.stale = true;
  }

  // Changing

  private changeWithUndo(action: BulkAction, ids: number[]) {
    const { patch, done } = ACTIONS[action];
    this.lastChange = { op: this.send(ids, patch), text: `${ids.length} ${done}` };
  }

  private send(ids: number[], patch: Patch): Op {
    const op: Op = { sent: ++this.clock, ids, patch, accepted: false };
    for (const id of ids) {
      const k = this.known.get(id);
      if (k && !this.counted.has(id)) this.counted.set(id, k.row);
    }
    this.ops.push(op);
    const answer = "unread" in patch ? setUnread(ids, patch.unread) : moveThreads(ids, patch.folder);
    answer.then(
      () => {
        op.accepted = true;
        this.lastAccepted = ++this.clock;
        if (this.changeError && op.sent > this.changeError.at) this.changeError = null;
        this.settle();
      },
      e => {
        this.ops = this.ops.filter(o => o !== op);
        this.changeError = { message: messageOf(e), at: ++this.clock };
        if (this.lastChange?.op === op) this.lastChange = null;
        this.settle();
      },
    );
    return op;
  }

  private settle() {
    while (this.ops[0]?.accepted) {
      const op = this.ops.shift()!;
      for (const id of op.ids) {
        const k = this.known.get(id);
        if (k) this.known.set(id, { ...k, row: patched(k.row, op.patch) });
      }
      this.folded.push({ op, at: ++this.clock });
    }
    this.catchUp();
    this.emit();
  }

  private close() {
    this.openId = null;
    this.threadRead = null;
    this.messages = null;
  }

  // What is on screen

  /** a thread with the changes still waiting for the server */
  private shown(id: number): Row | undefined {
    const k = this.known.get(id);
    return k && this.ops.reduce((r, op) => (op.ids.includes(id) ? patched(r, op.patch) : r), k.row);
  }

  private emit() {
    const starts = this.reads().flatMap(r => (r.start === null ? [] : [r.start]));
    this.folded = this.folded.filter(f => starts.some(s => s < f.at));
    this.view = this.look();
    for (const l of this.listeners) l();
  }

  private look(): View {
    const all = new Map<number, Row>();
    for (const [id, { row }] of this.known) all.set(id, row);
    for (const { ids, patch } of this.ops)
      for (const id of ids) { const r = all.get(id); if (r) all.set(id, patched(r, patch)); }

    const inFolder = (f: Folder) => [...all.values()].filter(r => r.folder === f);
    const unreadIn = (f: Folder) => {
      if (!this.counts) return null;
      if (this.lists[f].loaded) return inFolder(f).filter(r => r.unread).length;
      let n = this.counts[f];
      for (const [id, was] of this.counted) {
        const now = all.get(id) ?? was;
        n += Number(now.unread && now.folder === f) - Number(was.unread && was.folder === f);
      }
      return Math.max(0, n);
    };

    const read = this.searchRead ?? this.lists[this.folder];
    let rows: Row[] | null = null;
    if (this.searchRead) rows = this.found && this.found.ids.flatMap(id => all.get(id) ?? []);
    else if (read.loaded) rows = inFolder(this.folder).sort((a, b) => b.at - a.at);

    // a row that left the screen isn't checked when it comes back
    const onScreen = new Set(rows?.map(r => r.id));
    if ([...this.checked].some(id => !onScreen.has(id)))
      this.checked = new Set([...this.checked].filter(id => onScreen.has(id)));
    const picked = (rows ?? []).filter(r => this.checked.has(r.id));
    const can = (a: BulkAction) => picked.some(r => changes(r, ACTIONS[a].patch));

    const openRow = this.openId === null ? undefined : all.get(this.openId);
    const failed = (r: Read | null) => (r && !r.loaded && r.start === null ? r.error : null);
    return {
      folder: this.folder,
      query: this.query,
      unread: { inbox: unreadIn("inbox"), archive: unreadIn("archive") },
      rows,
      listError: failed(read),
      searching: !!this.searchRead && this.searchRead.start !== null,
      resultsFor: this.found?.query ?? null,
      checked: this.checked,
      can: { "mark-read": can("mark-read"), "mark-unread": can("mark-unread"), archive: can("archive"), "to-inbox": can("to-inbox") },
      updating: this.reads().some(r => (r.loaded || this.updateFailed(r)) && (r.stale || r.start !== null)),
      updateError: this.reads().find(r => this.updateFailed(r))?.error ?? null,
      changeError: this.changeError?.message ?? null,
      lastChange: this.lastChange?.text ?? null,
      open: openRow ? { row: openRow, messages: this.messages, error: failed(this.threadRead) } : null,
    };
  }
}
