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

export type Counts = { inbox: number; archive: number };
export type ActionName = "markRead" | "markUnread" | "archive" | "toInbox";
export const FOLDERS: readonly Folder[] = ["inbox", "archive"];

type Change = { kind: "folder"; folder: Folder } | { kind: "unread"; unread: boolean };
type Slot = "counts" | "thread" | "search" | "list:inbox" | "list:archive";

/** a change sent to the server; `acked` once the server accepted it */
interface Op {
  seq: number;
  ids: number[];
  change: Change;
  acked: boolean;
}

interface Last {
  seq: number;
  label: string;
  ids: number[];
  undo: Change;
}

interface Failure {
  message: string;
  query?: string;
}

export interface ThreadView {
  id: number;
  subject?: string;
  folder?: Folder;
  messages?: Message[];
  loading: boolean;
  error?: string;
}

export type ThreadsView =
  | { kind: "loading" }
  | { kind: "searching" }
  | { kind: "error"; message: string }
  | { kind: "ok" };

export interface View {
  folder: Folder;
  query: string;
  searching: boolean;
  counts?: Counts;
  status?: { kind: "updating" } | { kind: "failed"; message: string };
  threads: ThreadsView;
  /** a search is running beside rows that are already on screen */
  busy: boolean;
  resultsFor?: string;
  rows: Row[];
  checked: number[];
  actions: Record<ActionName, number[]>;
  thread?: ThreadView;
  last?: { label: string };
  changeError?: string;
}

const ACTIONS: Record<ActionName, { change: Change; undo: Change; label: string }> = {
  markRead: { change: { kind: "unread", unread: false }, undo: { kind: "unread", unread: true }, label: "marked read" },
  markUnread: { change: { kind: "unread", unread: true }, undo: { kind: "unread", unread: false }, label: "marked unread" },
  archive: { change: { kind: "folder", folder: "archive" }, undo: { kind: "folder", folder: "inbox" }, label: "archived" },
  toInbox: { change: { kind: "folder", folder: "inbox" }, undo: { kind: "folder", folder: "archive" }, label: "moved to inbox" },
};

const contrib = (r: Row, f: Folder): number => (r.folder === f && r.unread ? 1 : 0);
const applyChange = (r: Row, c: Change): Row => (c.kind === "folder" ? { ...r, folder: c.folder } : { ...r, unread: c.unread });
const strip = ({ id, from, subject, at, unread, folder }: Row): Row => ({ id, from, subject, at, unread, folder });
const byNewest = (a: Row, b: Row): number => b.at - a.at;
const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const listSlot = (f: Folder): Slot => (f === "inbox" ? "list:inbox" : "list:archive");

/**
 * The client's copy of the mailbox. `base` is the last the server said (per thread), `ops` are the
 * changes sent but not yet folded into `base`. What is shown is `base` with `ops` applied in order.
 * A change is folded in once it is accepted and every change sent before it is folded too; the server
 * handles changes in order, so this keeps the same result as the server.
 */
export class MailStore {
  private base = new Map<number, Row>();
  private ops: Op[] = [];
  /** how many times `base` has changed by folding; a read sent before a fold may be stale */
  private folds = 0;
  private counter = 0;
  private counts: Counts | undefined = undefined;
  private loaded = new Set<Folder>();
  /** the request each slot is waiting on; an answer to any other request is ignored */
  private inflight = new Map<Slot, number>();
  private failures = new Map<Slot, Failure>();
  private folder: Folder = "inbox";
  private query = "";
  private found: { query: string; ids: number[] } | undefined = undefined;
  private open: { id: number; messages?: Message[] } | undefined = undefined;
  private checked = new Set<number>();
  private changeError: { message: string; seq: number } | undefined = undefined;
  private last: Last | undefined = undefined;
  private stopWatching: (() => void) | undefined = undefined;
  private listeners = new Set<() => void>();
  private view: View;

  constructor() {
    this.view = this.derive();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): View => this.view;

  /** begin loading and watching the mailbox; returns the function that stops watching */
  start(): () => void {
    this.stopWatching = watchMailbox(() => this.externalChange());
    if (!this.counts && !this.inflight.has("counts")) this.requestCounts();
    this.loadList(this.folder);
    this.changed();
    return () => {
      this.stopWatching?.();
      this.stopWatching = undefined;
    };
  }

  selectFolder(folder: Folder): void {
    this.folder = folder;
    this.query = "";
    this.checked = new Set();
    this.inflight.delete("search");
    this.failures.delete("search");
    this.loadList(folder);
    this.changed();
  }

  setQuery(query: string): void {
    this.query = query;
    this.checked = new Set();
    if (query.trim() === "") {
      this.inflight.delete("search");
      this.failures.delete("search");
    } else {
      this.runSearch(query);
    }
    this.changed();
  }

  toggle(id: number): void {
    const next = new Set(this.checked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.checked = next;
    this.changed();
  }

  act(name: ActionName): void {
    const ids = this.view.actions[name];
    if (ids.length === 0) return;
    const spec = ACTIONS[name];
    const op = this.issue(ids, spec.change);
    this.last = { seq: op.seq, label: `${ids.length} ${spec.label}`, ids, undo: spec.undo };
    this.checked = new Set();
    this.changed();
  }

  undo(): void {
    const last = this.last;
    if (!last) return;
    this.last = undefined;
    this.issue(last.ids, last.undo);
    this.changed();
  }

  openThread(id: number): void {
    const row = this.optimistic().get(id);
    if (!row) return;
    if (row.unread) this.issue([id], { kind: "unread", unread: false });
    this.open = { id };
    this.fetchOpen();
    this.changed();
  }

  keepUnread(): void {
    const id = this.open?.id;
    if (id === undefined) return;
    this.issue([id], { kind: "unread", unread: true });
    this.closeThread();
    this.changed();
  }

  archiveOpen(): void {
    const id = this.open?.id;
    if (id === undefined) return;
    if (this.optimistic().get(id)?.folder !== "inbox") return;
    const op = this.issue([id], { kind: "folder", folder: "archive" });
    this.last = { seq: op.seq, label: "1 archived", ids: [id], undo: { kind: "folder", folder: "inbox" } };
    this.closeThread();
    this.changed();
  }

  retry(): void {
    if (this.query.trim() !== "") this.runSearch(this.query);
    else this.requestList(this.folder);
  }

  retryThread(): void {
    this.fetchOpen();
  }

  retryUpdate(): void {
    if (this.failures.has("counts")) this.requestCounts();
    for (const f of FOLDERS) {
      if (this.loaded.has(f) && this.failures.has(listSlot(f))) this.requestList(f);
    }
    if (this.open?.messages !== undefined && this.failures.has("thread")) this.fetchOpen();
  }

  // ---- reads ----

  /** send a read; its answer is applied only if it is still the latest for its slot and nothing was folded since */
  private request<T>(slot: Slot, call: () => Promise<T>, apply: (value: T) => void, query?: string): void {
    const id = ++this.counter;
    const folds = this.folds;
    this.inflight.set(slot, id);
    this.failures.delete(slot);
    const current = (): boolean => this.inflight.get(slot) === id;
    call().then(
      (value) => {
        if (!current()) return;
        this.inflight.delete(slot);
        if (this.folds !== folds) {
          this.request(slot, call, apply, query);
          return;
        }
        apply(value);
        this.changed();
      },
      (error: unknown) => {
        if (!current()) return;
        this.inflight.delete(slot);
        this.failures.set(slot, { message: errorMessage(error), query });
        this.changed();
      },
    );
    this.changed();
  }

  private requestCounts(): void {
    this.request("counts", fetchCounts, (c) => {
      this.counts = { inbox: c.inbox, archive: c.archive };
    });
  }

  private requestList(f: Folder): void {
    this.request(listSlot(f), () => fetchThreads(f), (rows) => {
      this.absorbList(f, rows);
      this.loaded.add(f);
    });
  }

  private loadList(f: Folder): void {
    if (!this.loaded.has(f) && !this.inflight.has(listSlot(f))) this.requestList(f);
  }

  private runSearch(q: string): void {
    this.request("search", () => searchThreads(q), (rows) => {
      this.absorbRows(rows);
      this.found = { query: q, ids: rows.map((r) => r.id) };
    }, q);
  }

  private fetchOpen(): void {
    const id = this.open?.id;
    if (id === undefined) return;
    this.request("thread", () => fetchThread(id), (t) => {
      this.absorbRows([t]);
      if (this.open?.id === id) this.open = { id, messages: t.messages };
    });
  }

  private externalChange(): void {
    this.requestCounts();
    for (const f of FOLDERS) {
      if (this.loaded.has(f)) this.requestList(f);
    }
    if (this.query.trim() !== "") this.runSearch(this.query);
    this.fetchOpen();
  }

  private closeThread(): void {
    this.open = undefined;
    this.inflight.delete("thread");
    this.failures.delete("thread");
  }

  private absorbRows(rows: Row[]): void {
    for (const r of rows) this.base.set(r.id, strip(r));
  }

  private absorbList(folder: Folder, rows: Row[]): void {
    const incoming = new Set(rows.map((r) => r.id));
    const touched = this.touched();
    for (const [id, r] of this.base) {
      if (r.folder === folder && !incoming.has(id) && !touched.has(id)) this.base.delete(id);
    }
    this.absorbRows(rows);
  }

  // ---- changes ----

  private issue(ids: number[], change: Change): Op {
    const op: Op = { seq: ++this.counter, ids, change, acked: false };
    this.ops = [...this.ops, op];
    const call = change.kind === "folder" ? moveThreads(ids, change.folder) : setUnread(ids, change.unread);
    call.then(
      () => this.ack(op),
      (error: unknown) => this.decline(op, errorMessage(error)),
    );
    return op;
  }

  private ack(op: Op): void {
    if (!this.ops.includes(op)) return;
    op.acked = true;
    this.settle();
    if (this.changeError && op.seq > this.changeError.seq) this.changeError = undefined;
    this.changed();
  }

  private decline(op: Op, message: string): void {
    if (!this.ops.includes(op)) return;
    this.ops = this.ops.filter((o) => o !== op);
    this.changeError = { message, seq: op.seq };
    if (this.last?.seq === op.seq) this.last = undefined;
    this.settle();
    this.changed();
  }

  /** fold the accepted changes at the front of the queue into `base`, in the order they were sent */
  private settle(): void {
    let folded = false;
    let head = this.ops[0];
    while (head?.acked) {
      this.ops = this.ops.slice(1);
      this.foldOp(head);
      folded = true;
      head = this.ops[0];
    }
    if (folded) this.folds++;
  }

  private foldOp(op: Op): void {
    for (const id of op.ids) {
      const before = this.base.get(id);
      if (!before) continue;
      const after = applyChange(before, op.change);
      this.base.set(id, after);
      if (this.counts) {
        const next = { ...this.counts };
        for (const f of FOLDERS) next[f] += contrib(after, f) - contrib(before, f);
        this.counts = next;
      }
    }
  }

  // ---- what is shown ----

  private touched(): Set<number> {
    const ids = new Set<number>();
    for (const op of this.ops) for (const id of op.ids) ids.add(id);
    return ids;
  }

  private optimistic(): Map<number, Row> {
    const out = new Map(this.base);
    for (const op of this.ops) {
      for (const id of op.ids) {
        const r = out.get(id);
        if (r) out.set(id, applyChange(r, op.change));
      }
    }
    return out;
  }

  private countsView(opt: Map<number, Row>): Counts | undefined {
    const c = this.counts;
    if (!c) return undefined;
    const out = { inbox: c.inbox, archive: c.archive };
    for (const id of this.touched()) {
      const before = this.base.get(id);
      const after = opt.get(id);
      if (!before || !after) continue;
      for (const f of FOLDERS) out[f] += contrib(after, f) - contrib(before, f);
    }
    return out;
  }

  private sorted(ids: number[], opt: Map<number, Row>): Row[] {
    const rows: Row[] = [];
    for (const id of ids) {
      const r = opt.get(id);
      if (r) rows.push(r);
    }
    return rows.sort(byNewest);
  }

  private updateFailure(): string | undefined {
    const counts = this.failures.get("counts");
    if (counts) return counts.message;
    for (const f of FOLDERS) {
      const failure = this.failures.get(listSlot(f));
      if (failure && this.loaded.has(f)) return failure.message;
    }
    const thread = this.failures.get("thread");
    if (thread && this.open?.messages !== undefined) return thread.message;
    return undefined;
  }

  private updating(): boolean {
    if (this.counts && this.inflight.has("counts")) return true;
    for (const f of FOLDERS) {
      if (this.loaded.has(f) && this.inflight.has(listSlot(f))) return true;
    }
    return this.open?.messages !== undefined && this.inflight.has("thread");
  }

  private derive(): View {
    const opt = this.optimistic();
    const searching = this.query.trim() !== "";
    let threads: ThreadsView;
    let rows: Row[] = [];
    let resultsFor: string | undefined;
    let busy = false;

    if (searching) {
      busy = this.inflight.has("search");
      const failure = this.failures.get("search");
      if (failure && failure.query === this.query) {
        threads = { kind: "error", message: failure.message };
      } else if (this.found) {
        rows = this.sorted(this.found.ids, opt);
        resultsFor = this.found.query;
        threads = { kind: "ok" };
      } else {
        threads = { kind: "searching" };
      }
    } else if (this.loaded.has(this.folder)) {
      rows = [...opt.values()].filter((r) => r.folder === this.folder).sort(byNewest);
      threads = { kind: "ok" };
    } else {
      const failure = this.failures.get(listSlot(this.folder));
      threads = failure ? { kind: "error", message: failure.message } : { kind: "loading" };
    }

    const failed = this.updateFailure();
    const status: View["status"] = failed !== undefined
      ? { kind: "failed", message: failed }
      : this.updating() ? { kind: "updating" } : undefined;

    const checkedRows = rows.filter((r) => this.checked.has(r.id));
    const actions: Record<ActionName, number[]> = {
      markRead: checkedRows.filter((r) => r.unread).map((r) => r.id),
      markUnread: checkedRows.filter((r) => !r.unread).map((r) => r.id),
      archive: checkedRows.filter((r) => r.folder === "inbox").map((r) => r.id),
      toInbox: checkedRows.filter((r) => r.folder === "archive").map((r) => r.id),
    };

    let thread: ThreadView | undefined;
    if (this.open) {
      const messages = this.open.messages;
      const row = opt.get(this.open.id);
      const failure = this.failures.get("thread");
      thread = {
        id: this.open.id,
        subject: row?.subject,
        folder: row?.folder,
        messages,
        loading: messages === undefined && !failure,
        error: messages === undefined ? failure?.message : undefined,
      };
    }

    return {
      folder: this.folder,
      query: this.query,
      searching,
      counts: this.countsView(opt),
      status,
      threads,
      busy,
      resultsFor,
      rows,
      checked: checkedRows.map((r) => r.id),
      actions,
      thread,
      last: this.last ? { label: this.last.label } : undefined,
      changeError: this.changeError?.message,
    };
  }

  private changed(): void {
    let view = this.derive();
    if (view.checked.length !== this.checked.size) {
      this.checked = new Set(view.checked);
      view = this.derive();
    }
    this.view = view;
    for (const listener of this.listeners) listener();
  }
}
