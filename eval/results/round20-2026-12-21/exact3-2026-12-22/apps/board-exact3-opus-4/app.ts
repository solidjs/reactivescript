import * as api from './src/api.js';

// ---------------------------------------------------------------------------
// Types shared with app.contract
// ---------------------------------------------------------------------------

type Col = "todo" | "doing" | "done";
const COLS: Col[] = ["todo", "doing", "done"];
const NAMES: Record<Col, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type Card = { id: number; title: string; done: number; total: number };
type Item = { id: number; text: string; done: boolean };

export type CardView = {
  key: string;
  id: number;
  label: string;
  adding: boolean;
  // 0 = no button, 1 = enabled, 2 = disabled
  left: number;
  right: number;
  up: boolean;
  down: boolean;
};
export type ColView = { heading: string; status: string; error: string; cards: CardView[] };
export type ItemView = { key: string; id: number; label: string; adding: boolean };
export type BoardView = {
  todo: ColView;
  doing: ColView;
  done: ColView;
  moveError: string;
  addError: string;
  archiveError: string;
  hasSel: boolean;
  selId: number;
  selTitle: string;
  selColumn: string;
  renameError: string;
  itemError: string;
  listStatus: string;
  listError: string;
  items: ItemView[];
  progress: string;
};
export type ArchivedView = { key: string; id: number; label: string };
export type ArchiveView = { status: string; error: string; rows: ArchivedView[]; restoreError: string };

const message = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === "string" ? e : "request failed";

// ---------------------------------------------------------------------------
// Board state. `cols` hold what the server last told us (plus the writes it
// has accepted since); `ops` are this page's writes still in the air, applied
// on top every time the view is computed. A declined write just leaves `ops`,
// so taking it back never disturbs another write that is still out.
// ---------------------------------------------------------------------------

type ColState = {
  status: "loading" | "error" | "ok";
  error: string;
  cards: Card[];
  seq: number; // latest request for this column; older answers are dropped
  issuedAt: number; // accepted[col] when the latest request was asked
  background: boolean; // latest request is a silent refresh
};

type Op =
  | { k: "move"; op: number; id: number; col: Col; index: number }
  | { k: "add"; op: number; title: string }
  | { k: "rename"; op: number; id: number; title: string }
  | { k: "archive"; op: number; id: number }
  | { k: "toggle"; op: number; cardId: number; itemId: number; done: boolean }
  | { k: "addItem"; op: number; cardId: number; text: string };

type ListState = {
  cardId: number;
  status: "loading" | "error" | "ok";
  error: string;
  items: Item[];
  seq: number;
  issuedAt: number;
  background: boolean;
};

type Board = {
  alive: boolean;
  cols: Record<Col, ColState>;
  accepted: Record<Col, number>; // accepted writes that touch each column
  listAccepted: Map<number, number>; // accepted checklist writes, per card
  stale: Set<Col>;
  listStale: Set<number>;
  ops: Op[];
  inflight: number;
  known: Map<string, boolean>; // server-side done of checklist items
  moveError: string;
  addError: string;
  archiveError: string;
  selected: number | null;
  renameError: string;
  itemError: string;
  list: ListState | null;
};

let nextOp = 1;
let nextSeq = 1;

function freshCol(): ColState {
  return { status: "loading", error: "", cards: [], seq: 0, issuedAt: 0, background: false };
}

function freshBoard(): Board {
  return {
    alive: true,
    cols: { todo: freshCol(), doing: freshCol(), done: freshCol() },
    accepted: { todo: 0, doing: 0, done: 0 },
    listAccepted: new Map(),
    stale: new Set(),
    listStale: new Set(),
    ops: [],
    inflight: 0,
    known: new Map(),
    moveError: "",
    addError: "",
    archiveError: "",
    selected: null,
    renameError: "",
    itemError: "",
    list: null,
  };
}

let B: Board = freshBoard();
B.alive = false;
let boardOut: ReadableStreamDefaultController<BoardView> | null = null;

function emitBoard() {
  if (!boardOut || !B.alive) return;
  try {
    boardOut.enqueue(boardView());
  } catch {
    boardOut = null;
  }
}

// --- reads -----------------------------------------------------------------

function loadColumn(b: Board, col: Col, background: boolean) {
  const st = b.cols[col];
  const seq = nextSeq++;
  st.seq = seq;
  st.issuedAt = b.accepted[col];
  st.background = background;
  b.stale.delete(col);
  if (!background) {
    st.status = "loading";
    st.error = "";
  }
  let p: Promise<Card[]>;
  try {
    p = api.fetchCards(col);
  } catch (e) {
    p = Promise.reject(e);
  }
  p.then(
    cards => {
      if (B !== b || !b.alive || st.seq !== seq) return;
      if (st.status === "ok" && b.accepted[col] !== st.issuedAt) {
        // A write of ours was accepted after this was asked: the answer may predate it.
        b.stale.add(col);
        refreshIfQuiet(b);
        return;
      }
      st.status = "ok";
      st.error = "";
      st.cards = (Array.isArray(cards) ? cards : []).map(c => ({
        id: Number(c.id),
        title: String(c.title),
        done: Number(c.done) || 0,
        total: Number(c.total) || 0,
      }));
      emitBoard();
    },
    err => {
      if (B !== b || !b.alive || st.seq !== seq) return;
      if (st.background && st.status === "ok") return; // keep what we show
      st.status = "error";
      st.error = message(err);
      emitBoard();
    },
  );
}

function loadList(b: Board, cardId: number, background: boolean) {
  if (!b.list || b.list.cardId !== cardId) {
    b.list = { cardId, status: "loading", error: "", items: [], seq: 0, issuedAt: 0, background };
  }
  const l = b.list;
  const seq = nextSeq++;
  l.seq = seq;
  l.issuedAt = b.listAccepted.get(cardId) ?? 0;
  l.background = background;
  b.listStale.delete(cardId);
  if (!background) {
    l.status = "loading";
    l.error = "";
  }
  let p: Promise<Item[]>;
  try {
    p = api.fetchChecklist(cardId);
  } catch (e) {
    p = Promise.reject(e);
  }
  p.then(
    items => {
      if (B !== b || !b.alive || b.list !== l || l.seq !== seq) return;
      if (l.status === "ok" && (b.listAccepted.get(cardId) ?? 0) !== l.issuedAt) {
        b.listStale.add(cardId);
        refreshIfQuiet(b);
        return;
      }
      l.status = "ok";
      l.error = "";
      l.items = (Array.isArray(items) ? items : []).map(i => ({ id: Number(i.id), text: String(i.text), done: !!i.done }));
      for (const it of l.items) {
        const k = itemKey(cardId, it.id);
        if (pendingToggle(b, cardId, it.id) === undefined) b.known.set(k, it.done);
        else if (b.known.has(k)) it.done = b.known.get(k)!;
      }
      emitBoard();
    },
    err => {
      if (B !== b || !b.alive || b.list !== l || l.seq !== seq) return;
      if (l.background && l.status === "ok") return;
      l.status = "error";
      l.error = message(err);
      emitBoard();
    },
  );
}

/** Ask again for whatever our writes may have changed, once none of them is still out. */
function refreshIfQuiet(b: Board) {
  if (b.inflight > 0 || !b.alive || B !== b) return;
  for (const col of COLS) {
    if (b.stale.has(col) && b.cols[col].status === "ok") loadColumn(b, col, true);
  }
  if (b.list && b.listStale.has(b.list.cardId) && b.list.status === "ok") loadList(b, b.list.cardId, true);
  b.listStale.clear();
}

// --- the displayed board ---------------------------------------------------

type Shown = { card: Card | null; key: string; title: string };

const itemKey = (cardId: number, itemId: number) => `${cardId}:${itemId}`;

function pendingToggle(b: Board, cardId: number, itemId: number): boolean | undefined {
  let v: boolean | undefined;
  for (const o of b.ops) if (o.k === "toggle" && o.cardId === cardId && o.itemId === itemId) v = o.done;
  return v;
}

function countDeltas(b: Board, cardId: number): { done: number; total: number } {
  let done = 0;
  let total = 0;
  const seen = new Set<number>();
  for (const o of b.ops) {
    if (o.k === "addItem" && o.cardId === cardId) total++;
    if (o.k === "toggle" && o.cardId === cardId && !seen.has(o.itemId)) {
      seen.add(o.itemId);
      const want = pendingToggle(b, cardId, o.itemId)!;
      const was = b.known.get(itemKey(cardId, o.itemId));
      if (was !== undefined && was !== want) done += want ? 1 : -1;
    }
  }
  return { done, total };
}

function displayed(b: Board): Record<Col, Shown[]> {
  const out: Record<Col, Shown[]> = { todo: [], doing: [], done: [] };
  for (const col of COLS) {
    out[col] = b.cols[col].cards.map(c => ({ card: c, key: `c${c.id}`, title: c.title }));
  }
  const find = (id: number): [Col, number] | null => {
    for (const col of COLS) {
      const i = out[col].findIndex(s => s.card !== null && s.card.id === id);
      if (i >= 0) return [col, i];
    }
    return null;
  };
  for (const o of b.ops) {
    if (o.k === "move") {
      const at = find(o.id);
      if (!at) continue;
      const [s] = out[at[0]].splice(at[1], 1);
      const dest = out[o.col];
      dest.splice(Math.max(0, Math.min(o.index, dest.length)), 0, s);
    } else if (o.k === "archive") {
      const at = find(o.id);
      if (at) out[at[0]].splice(at[1], 1);
    } else if (o.k === "rename") {
      const at = find(o.id);
      if (at) out[at[0]][at[1]] = { ...out[at[0]][at[1]], title: o.title };
    } else if (o.k === "add") {
      out.todo.push({ card: null, key: `a${o.op}`, title: o.title });
    }
  }
  // Cards still being added stay at the bottom of To do.
  out.todo = [...out.todo.filter(s => s.card), ...out.todo.filter(s => !s.card)];
  return out;
}

function boardView(): BoardView {
  const b = B;
  const shown = displayed(b);
  const doingFull = shown.doing.length >= WIP_LIMIT;
  const sideState = (target: Col | undefined): number => {
    if (!target) return 0;
    if (b.cols[target].status !== "ok") return 2;
    if (target === "doing" && doingFull) return 2;
    return 1;
  };
  const colView = (col: Col, ci: number): ColView => {
    const st = b.cols[col];
    const list = shown[col];
    const ok = st.status === "ok";
    let lastReal = -1;
    for (let j = list.length - 1; j >= 0; j--) if (list[j].card) { lastReal = j; break; }
    const cards: CardView[] = !ok
      ? []
      : list.map((s, i) => {
          if (!s.card) {
            return { key: s.key, id: 0, label: `${s.title} (adding…)`, adding: true, left: 0, right: 0, up: false, down: false };
          }
          const d = countDeltas(b, s.card.id);
          return {
            key: s.key,
            id: s.card.id,
            label: `#${s.card.id} ${s.title} · ${s.card.done + d.done}/${s.card.total + d.total}`,
            adding: false,
            left: sideState(COLS[ci - 1]),
            right: sideState(COLS[ci + 1]),
            up: i > 0,
            down: i < lastReal,
          };
        });
    return { heading: ok ? `${NAMES[col]} (${list.length})` : NAMES[col], status: st.status, error: st.error, cards };
  };

  let hasSel = false;
  let selTitle = "";
  let selColumn = "";
  if (b.selected !== null) {
    for (const col of COLS) {
      const s = shown[col].find(x => x.card && x.card.id === b.selected);
      if (s) {
        hasSel = true;
        selTitle = `#${b.selected} ${s.title}`;
        selColumn = `in ${NAMES[col]}`;
      }
    }
  }

  let items: ItemView[] = [];
  let listStatus = "";
  let listError = "";
  let progress = "";
  if (hasSel && b.list && b.list.cardId === b.selected) {
    const l = b.list;
    listStatus = l.status;
    listError = l.error;
    if (l.status === "ok") {
      const cardId = l.cardId;
      const rows = l.items.map(it => {
        const p = pendingToggle(b, cardId, it.id);
        return { id: it.id, text: it.text, done: p === undefined ? it.done : p, adding: false, key: `i${it.id}` };
      });
      for (const o of b.ops) {
        if (o.k === "addItem" && o.cardId === cardId) rows.push({ id: 0, text: o.text, done: false, adding: true, key: `n${o.op}` });
      }
      items = rows.map(r => ({
        key: r.key,
        id: r.id,
        label: `${r.done ? "[x]" : "[ ]"} ${r.text}${r.adding ? " (adding…)" : ""}`,
        adding: r.adding,
      }));
      progress = `${rows.filter(r => r.done).length}/${rows.length} done`;
    }
  }

  return {
    todo: colView("todo", 0),
    doing: colView("doing", 1),
    done: colView("done", 2),
    moveError: b.moveError,
    addError: b.addError,
    archiveError: b.archiveError,
    hasSel,
    selId: hasSel ? (b.selected as number) : 0,
    selTitle,
    selColumn,
    renameError: hasSel ? b.renameError : "",
    itemError: hasSel ? b.itemError : "",
    listStatus,
    listError,
    items,
    progress,
  };
}

function locate(b: Board, id: number): { col: Col; index: number } | null {
  const shown = displayed(b);
  for (const col of COLS) {
    const i = shown[col].findIndex(s => s.card !== null && s.card.id === id);
    if (i >= 0) return { col, index: i };
  }
  return null;
}

function baseColumnOf(b: Board, id: number): Col | null {
  for (const col of COLS) if (b.cols[col].cards.some(c => c.id === id)) return col;
  return null;
}

/** Run one write: show it at once, ask the server, then keep it or take it back. */
function write<T>(
  b: Board,
  op: Op,
  call: () => Promise<T>,
  accept: (reply: T) => void,
  decline: (msg: string) => void,
  affected: () => (Col | null)[],
) {
  b.ops.push(op);
  b.inflight++;
  emitBoard();
  let p: Promise<T>;
  try {
    p = call();
  } catch (e) {
    p = Promise.reject(e);
  }
  p.then(
    reply => {
      if (B !== b || !b.alive) return;
      const cols = affected();
      b.ops = b.ops.filter(o => o !== op);
      b.inflight--;
      try {
        accept(reply);
      } catch {
        // a malformed answer still means the server took the write
      }
      for (const c of cols) {
        if (!c) continue;
        b.accepted[c]++;
        b.stale.add(c);
      }
      refreshIfQuiet(b);
      emitBoard();
    },
    err => {
      if (B !== b || !b.alive) return;
      const cols = affected();
      b.ops = b.ops.filter(o => o !== op);
      b.inflight--;
      decline(message(err));
      for (const c of cols) if (c) b.stale.add(c);
      refreshIfQuiet(b);
      emitBoard();
    },
  );
}

// ---------------------------------------------------------------------------
// Sources Contract calls
// ---------------------------------------------------------------------------

/** The board page: a live view that starts afresh (loads again, nothing selected) for each epoch. */
export function boardPage(epoch: number): BoardView {
  void epoch;
  B.alive = false;
  const b = freshBoard();
  B = b;
  let mine: ReadableStreamDefaultController<BoardView> | null = null;
  // The host reads a ReadableStream answer as a live series of replies.
  const stream = new ReadableStream<BoardView>({
    start(controller) {
      mine = controller;
      boardOut = controller;
      for (const col of COLS) loadColumn(b, col, false);
      controller.enqueue(boardView());
    },
    cancel() {
      if (boardOut === mine) boardOut = null;
      if (B === b) b.alive = false;
    },
  });
  return stream as unknown as BoardView;
}

export function retryColumn(col: string): boolean {
  const b = B;
  if (!b.alive || !COLS.includes(col as Col)) return false;
  const c = col as Col;
  if (b.cols[c].status === "ok") return false;
  loadColumn(b, c, false);
  emitBoard();
  return true;
}

export function moveCard(id: number, dir: string): boolean {
  const b = B;
  if (!b.alive) return false;
  const shown = displayed(b);
  const at = locate(b, id);
  if (!at) return false;
  const ci = COLS.indexOf(at.col);
  let col: Col = at.col;
  let index = at.index;
  if (dir === "left" || dir === "right") {
    const target = COLS[ci + (dir === "left" ? -1 : 1)];
    if (!target || b.cols[target].status !== "ok") return false;
    if (target === "doing" && shown.doing.length >= WIP_LIMIT) return false;
    col = target;
    index = shown[target].filter(s => s.card).length;
  } else if (dir === "up") {
    if (at.index === 0) return false;
    index = at.index - 1;
  } else if (dir === "down") {
    const list = shown[at.col];
    if (at.index + 1 >= list.length || !list[at.index + 1].card) return false;
    index = at.index + 1;
  } else return false;
  const from = at.col;
  b.moveError = "";
  const op: Op = { k: "move", op: nextOp++, id, col, index };
  write(
    b,
    op,
    () => api.moveCard(id, col, index),
    reply => {
      // The server has it there now: move it in the base as well.
      let card: Card | undefined;
      for (const c of COLS) {
        const i = b.cols[c].cards.findIndex(x => x.id === id);
        if (i >= 0) [card] = b.cols[c].cards.splice(i, 1);
      }
      if (!card) return;
      const rc = reply && COLS.includes(reply.column as Col) ? (reply.column as Col) : col;
      const ri = reply && typeof reply.index === "number" ? reply.index : index;
      const dest = b.cols[rc].cards;
      dest.splice(Math.max(0, Math.min(ri, dest.length)), 0, card);
    },
    msg => {
      b.moveError = `move error: ${msg}`;
    },
    () => [from, col],
  );
  return true;
}

export function addCard(title: string): boolean {
  const b = B;
  const t = title.trim();
  if (!b.alive || t === "") return false;
  b.addError = "";
  const op: Op = { k: "add", op: nextOp++, title: t };
  write(
    b,
    op,
    () => api.addCard("todo", t),
    reply => {
      const id = Number(reply.id);
      if (!COLS.some(c => b.cols[c].cards.some(x => x.id === id))) {
        b.cols.todo.cards.push({ id, title: typeof reply.title === "string" ? reply.title : t, done: 0, total: 0 });
      }
    },
    msg => {
      b.addError = `add error: ${msg}`;
    },
    () => ["todo"],
  );
  return true;
}

export function selectCard(id: number): boolean {
  const b = B;
  if (!b.alive) return false;
  if (b.selected === id) return true;
  b.selected = id;
  b.renameError = "";
  b.itemError = "";
  b.list = null;
  loadList(b, id, false);
  emitBoard();
  return true;
}

export function renameCard(id: number, title: string): boolean {
  const b = B;
  const t = title.trim();
  if (!b.alive || t === "" || !locate(b, id)) return false;
  b.renameError = "";
  const op: Op = { k: "rename", op: nextOp++, id, title: t };
  write(
    b,
    op,
    () => api.renameCard(id, t),
    reply => {
      for (const c of COLS) {
        const card = b.cols[c].cards.find(x => x.id === id);
        if (card) card.title = typeof reply?.title === "string" ? reply.title : t;
      }
    },
    msg => {
      if (b.selected === id) b.renameError = `rename error: ${msg}`;
    },
    () => [baseColumnOf(b, id)],
  );
  return true;
}

export function archiveCard(id: number): boolean {
  const b = B;
  if (!b.alive || !locate(b, id)) return false;
  if (b.selected === id) {
    b.selected = null;
    b.list = null;
    b.renameError = "";
    b.itemError = "";
  }
  b.archiveError = "";
  const op: Op = { k: "archive", op: nextOp++, id };
  write(
    b,
    op,
    () => api.archiveCard(id),
    () => {
      for (const c of COLS) b.cols[c].cards = b.cols[c].cards.filter(x => x.id !== id);
    },
    msg => {
      b.archiveError = `archive error: ${msg}`;
    },
    () => [baseColumnOf(b, id)],
  );
  return true;
}

export function toggleItem(cardId: number, itemId: number): boolean {
  const b = B;
  if (!b.alive || !b.list || b.list.cardId !== cardId || b.list.status !== "ok") return false;
  const it = b.list.items.find(x => x.id === itemId);
  if (!it) return false;
  const k = itemKey(cardId, itemId);
  const now = pendingToggle(b, cardId, itemId) ?? it.done;
  if (!b.known.has(k)) b.known.set(k, it.done);
  const done = !now;
  b.itemError = "";
  const op: Op = { k: "toggle", op: nextOp++, cardId, itemId, done };
  write(
    b,
    op,
    () => api.toggleItem(cardId, itemId, done),
    reply => {
      const val = reply && typeof reply.done === "boolean" ? reply.done : done;
      const was = b.known.get(k);
      if (was !== undefined && was !== val) {
        for (const c of COLS) {
          const card = b.cols[c].cards.find(x => x.id === cardId);
          if (card) card.done += val ? 1 : -1;
        }
      }
      b.known.set(k, val);
      if (b.list && b.list.cardId === cardId) {
        const row = b.list.items.find(x => x.id === itemId);
        if (row) row.done = val;
      }
      b.listAccepted.set(cardId, (b.listAccepted.get(cardId) ?? 0) + 1);
      b.listStale.add(cardId);
    },
    msg => {
      if (b.selected === cardId) b.itemError = `item error: ${msg}`;
      b.listStale.add(cardId);
    },
    () => [baseColumnOf(b, cardId)],
  );
  return true;
}

export function addItem(cardId: number, text: string): boolean {
  const b = B;
  const t = text.trim();
  if (!b.alive || t === "" || !b.list || b.list.cardId !== cardId || b.list.status !== "ok") return false;
  b.itemError = "";
  const op: Op = { k: "addItem", op: nextOp++, cardId, text: t };
  write(
    b,
    op,
    () => api.addItem(cardId, t),
    reply => {
      for (const c of COLS) {
        const card = b.cols[c].cards.find(x => x.id === cardId);
        if (card) card.total += 1;
      }
      const item: Item = {
        id: Number(reply.id),
        text: typeof reply.text === "string" ? reply.text : t,
        done: !!reply.done,
      };
      b.known.set(itemKey(cardId, item.id), item.done);
      if (b.list && b.list.cardId === cardId && !b.list.items.some(x => x.id === item.id)) b.list.items.push(item);
      b.listAccepted.set(cardId, (b.listAccepted.get(cardId) ?? 0) + 1);
      b.listStale.add(cardId);
    },
    msg => {
      if (b.selected === cardId) b.itemError = `item error: ${msg}`;
      b.listStale.add(cardId);
    },
    () => [baseColumnOf(b, cardId)],
  );
  return true;
}

// ---------------------------------------------------------------------------
// The archive page
// ---------------------------------------------------------------------------

type Archived = { id: number; title: string };
type Arch = {
  alive: boolean;
  status: "loading" | "error" | "ok";
  error: string;
  rows: Archived[];
  seq: number;
  issuedAt: number;
  accepted: number;
  stale: boolean;
  inflight: number;
  restoring: Set<number>;
  restoreError: string;
};

function freshArch(): Arch {
  return { alive: true, status: "loading", error: "", rows: [], seq: 0, issuedAt: 0, accepted: 0, stale: false, inflight: 0, restoring: new Set(), restoreError: "" };
}

let A: Arch = freshArch();
A.alive = false;
let archOut: ReadableStreamDefaultController<ArchiveView> | null = null;

function archiveViewOf(a: Arch): ArchiveView {
  return {
    status: a.status,
    error: a.error,
    rows: a.status === "ok" ? a.rows.filter(r => !a.restoring.has(r.id)).map(r => ({ key: `r${r.id}`, id: r.id, label: `#${r.id} ${r.title}` })) : [],
    restoreError: a.restoreError,
  };
}

function emitArch() {
  if (!archOut || !A.alive) return;
  try {
    archOut.enqueue(archiveViewOf(A));
  } catch {
    archOut = null;
  }
}

function loadArchive(a: Arch, background: boolean) {
  const seq = nextSeq++;
  a.seq = seq;
  a.issuedAt = a.accepted;
  a.stale = false;
  if (!background) {
    a.status = "loading";
    a.error = "";
  }
  let p: Promise<Archived[]>;
  try {
    p = api.fetchArchived();
  } catch (e) {
    p = Promise.reject(e);
  }
  p.then(
    rows => {
      if (A !== a || !a.alive || a.seq !== seq) return;
      if (a.status === "ok" && a.accepted !== a.issuedAt) {
        a.stale = true;
        archRefreshIfQuiet(a);
        return;
      }
      a.status = "ok";
      a.error = "";
      a.rows = (Array.isArray(rows) ? rows : []).map(r => ({ id: Number(r.id), title: String(r.title) }));
      emitArch();
    },
    err => {
      if (A !== a || !a.alive || a.seq !== seq) return;
      if (background && a.status === "ok") return;
      a.status = "error";
      a.error = message(err);
      emitArch();
    },
  );
}

function archRefreshIfQuiet(a: Arch) {
  if (a.inflight > 0 || !a.alive || A !== a || !a.stale || a.status !== "ok") return;
  loadArchive(a, true);
}

/** The archive page: a live view that starts afresh for each epoch. */
export function archivePage(epoch: number): ArchiveView {
  void epoch;
  A.alive = false;
  const a = freshArch();
  A = a;
  let mine: ReadableStreamDefaultController<ArchiveView> | null = null;
  const stream = new ReadableStream<ArchiveView>({
    start(controller) {
      mine = controller;
      archOut = controller;
      loadArchive(a, false);
      controller.enqueue(archiveViewOf(a));
    },
    cancel() {
      if (archOut === mine) archOut = null;
      if (A === a) a.alive = false;
    },
  });
  return stream as unknown as ArchiveView;
}

export function retryArchive(): boolean {
  const a = A;
  if (!a.alive || a.status === "ok") return false;
  loadArchive(a, false);
  emitArch();
  return true;
}

export function restoreCard(id: number): boolean {
  const a = A;
  if (!a.alive || a.restoring.has(id) || !a.rows.some(r => r.id === id)) return false;
  a.restoring.add(id);
  a.restoreError = "";
  a.inflight++;
  emitArch();
  let p: Promise<unknown>;
  try {
    p = api.restoreCard(id);
  } catch (e) {
    p = Promise.reject(e);
  }
  p.then(
    () => {
      if (A !== a || !a.alive) return;
      a.inflight--;
      a.restoring.delete(id);
      a.rows = a.rows.filter(r => r.id !== id);
      a.accepted++;
      a.stale = true;
      archRefreshIfQuiet(a);
      emitArch();
    },
    err => {
      if (A !== a || !a.alive) return;
      a.inflight--;
      a.restoring.delete(id);
      a.restoreError = `restore error: ${message(err)}`;
      a.stale = true;
      archRefreshIfQuiet(a);
      emitArch();
    },
  );
  return true;
}
