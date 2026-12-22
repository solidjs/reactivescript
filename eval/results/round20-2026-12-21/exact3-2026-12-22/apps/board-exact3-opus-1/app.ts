import * as api from './src/api.js';

// The board's model. Each page keeps what the server last said (its base) and
// the writes still out (its ops). What the page shows is the base with the ops
// applied on top, in the order they were made, so a write that the server
// declines is undone by dropping its op, without disturbing any other write
// still out. An accepted write is folded into the base, and once no write is
// out the touched columns, checklist or archive are asked again, so changes
// other people make on the shared board show up.

type Col = "todo" | "doing" | "done";
const COLS: Col[] = ["todo", "doing", "done"];
const NAMES: Record<Col, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type Status = "loading" | "error" | "ok";

interface Card { id: number; title: string; done: number; total: number }
interface ShownCard extends Card { temp: string | null }
interface Item { id: number; text: string; done: boolean }
interface ShownItem extends Item { temp: string | null }

interface Column { status: Status; error: string; cards: Card[]; seq: number }
interface Checklist { cardId: number; status: Status; error: string; items: Item[]; seq: number }

type Op =
  | { kind: "move"; id: number; to: Col; index: number }
  | { kind: "archive"; id: number }
  | { kind: "rename"; id: number; title: string }
  | { kind: "add"; temp: string; title: string }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean }
  | { kind: "addItem"; cardId: number; temp: string; text: string };

interface Board {
  visit: number;
  cols: Record<Col, Column>;
  ops: Op[];
  inflight: number;
  writeEpoch: number;
  dirtyCols: Set<Col>;
  dirtyChecklists: Set<number>;
  moveError: string;
  addError: string;
  archiveError: string;
  selected: number | null;
  renameError: string;
  itemError: string;
  errorCard: number | null;
  checklist: Checklist | null;
}

interface Archive {
  visit: number;
  status: Status;
  error: string;
  rows: { id: number; title: string }[];
  restoring: number[];
  inflight: number;
  writeEpoch: number;
  dirty: boolean;
  seq: number;
  restoreError: string;
}

let board: Board | null = null;
let archive: Archive | null = null;
let seqCounter = 0;
let tempCounter = 0;

// ---------------------------------------------------------------- helpers

function message(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") {
    return (e as { message: string }).message;
  }
  return "unknown error";
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function isCol(v: unknown): v is Col {
  return v === "todo" || v === "doing" || v === "done";
}

function cleanCards(list: unknown): Card[] {
  if (!Array.isArray(list)) throw new Error("bad reply from server");
  const seen = new Set<number>();
  const out: Card[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const c = raw as Record<string, unknown>;
    const id = num(c.id, NaN);
    if (!Number.isFinite(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, title: str(c.title), done: num(c.done), total: num(c.total) });
  }
  return out;
}

function cleanItems(list: unknown): Item[] {
  if (!Array.isArray(list)) throw new Error("bad reply from server");
  const seen = new Set<number>();
  const out: Item[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const i = raw as Record<string, unknown>;
    const id = num(i.id, NaN);
    if (!Number.isFinite(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, text: str(i.text), done: i.done === true });
  }
  return out;
}

function call<T>(f: () => Promise<T>): Promise<T> {
  try {
    return Promise.resolve(f());
  } catch (e) {
    return Promise.reject(e);
  }
}

// ------------------------------------------------------- live snapshots

type Sub = () => void;
const subs = new Set<Sub>();
let scheduled = false;

function changed(): void {
  if (scheduled) return;
  scheduled = true;
  Promise.resolve().then(() => {
    scheduled = false;
    for (const s of [...subs]) s();
  });
}

function live<T>(snapshot: () => T): ReadableStream<T> {
  let sub: Sub | null = null;
  return new ReadableStream<T>({
    start(controller) {
      let last = "";
      const me: Sub = () => {
        const value = snapshot();
        const json = JSON.stringify(value);
        if (json === last) return;
        last = json;
        try {
          controller.enqueue(value);
        } catch {
          subs.delete(me);
        }
      };
      sub = me;
      subs.add(me);
      me();
    },
    cancel() {
      if (sub) subs.delete(sub);
    },
  });
}

// ------------------------------------------------------------- the board

function newBoard(visit: number): Board {
  const col = (): Column => ({ status: "loading", error: "", cards: [], seq: 0 });
  return {
    visit,
    cols: { todo: col(), doing: col(), done: col() },
    ops: [],
    inflight: 0,
    writeEpoch: 0,
    dirtyCols: new Set(),
    dirtyChecklists: new Set(),
    moveError: "",
    addError: "",
    archiveError: "",
    selected: null,
    renameError: "",
    itemError: "",
    errorCard: null,
    checklist: null,
  };
}

function current(visit: number): Board | null {
  return board && board.visit === visit ? board : null;
}

function findCard(cols: Record<Col, { id: number }[]>, id: number): { col: Col; index: number } | null {
  for (const col of COLS) {
    const index = cols[col].findIndex(c => c.id === id);
    if (index >= 0) return { col, index };
  }
  return null;
}

/**
 * `items` holds the done state of checklist items as the ops so far leave
 * them (keyed "card:item"), so a toggle counts on its card only when it
 * changes the item, whichever earlier toggles were dropped.
 */
function applyOp(cols: Record<Col, ShownCard[]>, op: Op, items: Map<string, boolean> = new Map()): void {
  switch (op.kind) {
    case "move": {
      const at = findCard(cols, op.id);
      if (!at) return;
      const [card] = cols[at.col].splice(at.index, 1);
      const dest = cols[op.to];
      dest.splice(Math.max(0, Math.min(op.index, dest.length)), 0, card);
      return;
    }
    case "archive": {
      const at = findCard(cols, op.id);
      if (at) cols[at.col].splice(at.index, 1);
      return;
    }
    case "rename": {
      const at = findCard(cols, op.id);
      if (at) cols[at.col][at.index] = { ...cols[at.col][at.index], title: op.title };
      return;
    }
    case "add":
      cols.todo.push({ id: 0, title: op.title, done: 0, total: 0, temp: op.temp });
      return;
    case "toggle": {
      const at = findCard(cols, op.cardId);
      if (!at) return;
      const key = `${op.cardId}:${op.itemId}`;
      const before = items.has(key) ? items.get(key)! : !op.done;
      items.set(key, op.done);
      const delta = (op.done ? 1 : 0) - (before ? 1 : 0);
      const c = cols[at.col][at.index];
      cols[at.col][at.index] = { ...c, done: Math.max(0, Math.min(c.total, c.done + delta)) };
      return;
    }
    case "addItem": {
      const at = findCard(cols, op.cardId);
      if (!at) return;
      const c = cols[at.col][at.index];
      cols[at.col][at.index] = { ...c, total: c.total + 1 };
      return;
    }
  }
}

function shownCols(b: Board): Record<Col, ShownCard[]> {
  const cols = {} as Record<Col, ShownCard[]>;
  for (const col of COLS) cols[col] = b.cols[col].cards.map(c => ({ ...c, temp: null }));
  const items = new Map<string, boolean>();
  const cl = b.checklist;
  if (cl && cl.status === "ok") for (const i of cl.items) items.set(`${cl.cardId}:${i.id}`, i.done);
  for (const op of b.ops) applyOp(cols, op, items);
  return cols;
}

function shownItems(b: Board): ShownItem[] {
  const cl = b.checklist;
  if (!cl) return [];
  const items: ShownItem[] = cl.items.map(i => ({ ...i, temp: null }));
  for (const op of b.ops) {
    if (op.kind === "toggle" && op.cardId === cl.cardId) {
      const i = items.findIndex(x => x.id === op.itemId && x.temp === null);
      if (i >= 0) items[i] = { ...items[i], done: op.done };
    } else if (op.kind === "addItem" && op.cardId === cl.cardId) {
      items.push({ id: 0, text: op.text, done: false, temp: op.temp });
    }
  }
  return items;
}

type BoardSnapshot = ReturnType<typeof boardSnapshot>;
type ArchiveSnapshot = ReturnType<typeof archiveSnapshot>;

function boardSnapshot(b: Board) {
  const shown = shownCols(b);
  const doingCount = shown.doing.length;
  const blocked = (to: Col, from: Col) =>
    b.cols[to].status !== "ok" || (to === "doing" && from !== "doing" && doingCount >= WIP_LIMIT);
  const cols = COLS.map((name, ci) => {
    const column = b.cols[name];
    const ok = column.status === "ok";
    const cards = ok ? shown[name] : [];
    return {
      name,
      heading: ok ? `${NAMES[name]} (${cards.length})` : NAMES[name],
      loading: column.status === "loading",
      failed: column.status === "error",
      error: column.error,
      cards: cards.map((c, i) => {
        const ready = c.temp === null;
        return {
          key: ready ? `c${c.id}` : c.temp!,
          id: c.id,
          label: ready ? `#${c.id} ${c.title} · ${c.done}/${c.total}` : `${c.title} (adding…)`,
          ready,
          showLeft: ready && ci > 0,
          showRight: ready && ci < COLS.length - 1,
          showUp: ready && i > 0,
          showDown: ready && i < cards.length - 1,
          leftOff: ci > 0 ? blocked(COLS[ci - 1], name) : false,
          rightOff: ci < COLS.length - 1 ? blocked(COLS[ci + 1], name) : false,
        };
      }),
    };
  });

  const at = b.selected === null ? null : findCard(shown, b.selected);
  const card = at ? shown[at.col][at.index] : null;
  const cl = b.checklist;
  const clOk = !!card && !!cl && cl.cardId === card.id && cl.status === "ok";
  const items = clOk ? shownItems(b) : [];
  const doneCount = items.filter(i => i.done).length;
  const mine = (e: string) => (card && b.errorCard === card.id ? e : "");
  return {
    cols,
    moveError: b.moveError,
    addError: b.addError,
    archiveError: b.archiveError,
    selected: !!card,
    selectedId: card ? card.id : -1,
    detailTitle: card ? `#${card.id} ${card.title}` : "",
    detailColumn: at ? `in ${NAMES[at.col]}` : "",
    renameError: mine(b.renameError),
    itemError: mine(b.itemError),
    checklistLoading: !!card && !!cl && cl.status === "loading",
    checklistFailed: !!card && !!cl && cl.status === "error",
    checklistReady: clOk,
    checklistError: cl && cl.status === "error" ? `checklist error: ${cl.error}` : "",
    items: items.map(i => ({
      key: i.temp ?? `i${i.id}`,
      id: i.id,
      label: `${i.done ? "[x]" : "[ ]"} ${i.text}${i.temp ? " (adding…)" : ""}`,
      ready: i.temp === null,
    })),
    progress: `${doneCount}/${items.length} done`,
  };
}

function loadColumn(b: Board, col: Col, background: boolean): void {
  const column = b.cols[col];
  const seq = ++seqCounter;
  const epoch = b.writeEpoch;
  column.seq = seq;
  if (!background) {
    column.status = "loading";
    column.error = "";
    changed();
  }
  call(() => api.fetchCards(col)).then(
    list => {
      if (board !== b || column.seq !== seq) return;
      let cards: Card[];
      try {
        cards = cleanCards(list);
      } catch (e) {
        if (!background) {
          column.status = "error";
          column.error = message(e);
          changed();
        }
        return;
      }
      if (background && b.writeEpoch !== epoch) {
        // A write started while this was out: its answer may not reflect it.
        b.dirtyCols.add(col);
        flush(b);
        return;
      }
      column.status = "ok";
      column.error = "";
      column.cards = cards;
      changed();
      flush(b);
    },
    e => {
      if (board !== b || column.seq !== seq) return;
      if (background) return; // keep showing the cards we have
      column.status = "error";
      column.error = message(e);
      changed();
    },
  );
}

function loadChecklist(b: Board, cardId: number, background: boolean): void {
  const seq = ++seqCounter;
  const epoch = b.writeEpoch;
  if (!background || !b.checklist || b.checklist.cardId !== cardId) {
    b.checklist = { cardId, status: "loading", error: "", items: [], seq };
    background = false;
    changed();
  } else {
    b.checklist.seq = seq;
  }
  call(() => api.fetchChecklist(cardId)).then(
    list => {
      const cl = b.checklist;
      if (board !== b || !cl || cl.seq !== seq || cl.cardId !== cardId) return;
      let items: Item[];
      try {
        items = cleanItems(list);
      } catch (e) {
        if (!background) {
          cl.status = "error";
          cl.error = message(e);
          changed();
        }
        return;
      }
      if (background && b.writeEpoch !== epoch) {
        b.dirtyChecklists.add(cardId);
        flush(b);
        return;
      }
      cl.status = "ok";
      cl.error = "";
      cl.items = items;
      changed();
    },
    e => {
      const cl = b.checklist;
      if (board !== b || !cl || cl.seq !== seq || cl.cardId !== cardId) return;
      if (background) return;
      cl.status = "error";
      cl.error = message(e);
      changed();
    },
  );
}

/** Ask again for what writes touched, once no write is out. */
function flush(b: Board): void {
  if (board !== b || b.inflight > 0) return;
  for (const col of [...b.dirtyCols]) {
    if (b.cols[col].status !== "ok") continue;
    b.dirtyCols.delete(col);
    loadColumn(b, col, true);
  }
  for (const id of [...b.dirtyChecklists]) {
    b.dirtyChecklists.delete(id);
    const cl = b.checklist;
    if (cl && cl.cardId === id && cl.status === "ok") loadChecklist(b, id, true);
  }
}

function baseColumnOf(b: Board, id: number): Col | null {
  const at = findCard({ todo: b.cols.todo.cards, doing: b.cols.doing.cards, done: b.cols.done.cards }, id);
  return at ? at.col : null;
}

function write<T>(
  b: Board,
  op: Op,
  send: () => Promise<T>,
  onOk: (reply: T) => void,
  onFail: (msg: string) => void,
  touched: () => { cols: (Col | null)[]; checklist?: number },
): void {
  b.ops.push(op);
  b.inflight++;
  b.writeEpoch++;
  changed();
  const settle = (ok: boolean, value: unknown) => {
    b.inflight--;
    const i = b.ops.indexOf(op);
    if (i >= 0) b.ops.splice(i, 1);
    const t = touched();
    if (board !== b) {
      // The page was left and opened again: the new page may have loaded
      // before this write landed, so ask its touched columns again.
      if (ok && board) {
        for (const col of COLS) board.dirtyCols.add(col);
        flush(board);
      }
      return;
    }
    if (ok) {
      try {
        onOk(value as T);
      } catch {
        // a malformed reply: the reload below brings the server's view
      }
    } else {
      onFail(message(value));
    }
    for (const col of t.cols) if (col) b.dirtyCols.add(col);
    for (const col of touched().cols) if (col) b.dirtyCols.add(col); // where it is now, too
    if (t.checklist !== undefined) b.dirtyChecklists.add(t.checklist);
    changed();
    flush(b);
  };
  call(send).then(r => settle(true, r), e => settle(false, e));
}

// The reply is a stream of snapshots (an ordinary read may answer with a
// ReadableStream of replies on the web); its type names one reply.
export function boardView(visit: number): BoardSnapshot {
  if (!board || board.visit !== visit) {
    const b = newBoard(visit);
    board = b;
    for (const col of COLS) loadColumn(b, col, false);
  }
  const b = board;
  return live(() => boardSnapshot(b)) as unknown as BoardSnapshot;
}

export function boardRetry(visit: number, col: string): boolean {
  const b = current(visit);
  if (!b || !isCol(col) || b.cols[col].status === "loading") return true;
  loadColumn(b, col, false);
  return true;
}

export function boardSelect(visit: number, id: number): boolean {
  const b = current(visit);
  if (!b || b.selected === id) return true;
  if (!findCard(shownCols(b), id)) return true;
  b.selected = id;
  b.renameError = "";
  b.itemError = "";
  b.errorCard = null;
  loadChecklist(b, id, false);
  return true;
}

export function boardMove(visit: number, id: number, dir: string): boolean {
  const b = current(visit);
  if (!b) return true;
  const shown = shownCols(b);
  const at = findCard(shown, id);
  if (!at || shown[at.col][at.index].temp !== null) return true;
  const ci = COLS.indexOf(at.col);
  let to: Col;
  let index: number;
  if (dir === "left" || dir === "right") {
    const ti = ci + (dir === "left" ? -1 : 1);
    if (ti < 0 || ti >= COLS.length) return true;
    to = COLS[ti];
    if (b.cols[to].status !== "ok") return true;
    if (to === "doing" && shown.doing.length >= WIP_LIMIT) return true;
    index = shown[to].length;
  } else if (dir === "up" || dir === "down") {
    const ti = at.index + (dir === "up" ? -1 : 1);
    if (ti < 0 || ti >= shown[at.col].length) return true;
    to = at.col;
    index = ti;
  } else {
    return true;
  }
  const from = at.col;
  b.moveError = "";
  const op: Op = { kind: "move", id, to, index };
  write(
    b,
    op,
    () => api.moveCard(id, to, index),
    reply => {
      const r = (reply ?? {}) as { column?: unknown; index?: unknown };
      const col = isCol(r.column) ? r.column : to;
      const idx = num(r.index, index);
      const base = { todo: [], doing: [], done: [] } as Record<Col, ShownCard[]>;
      for (const c of COLS) base[c] = b.cols[c].cards.map(x => ({ ...x, temp: null }));
      applyOp(base, { kind: "move", id, to: col, index: idx });
      for (const c of COLS) b.cols[c].cards = base[c].map(({ temp: _t, ...x }) => x);
    },
    msg => {
      b.moveError = `move error: ${msg}`;
    },
    () => ({ cols: [from, to] }),
  );
  return true;
}

export function boardAddCard(visit: number, title: string): boolean {
  const b = current(visit);
  const t = title.trim();
  if (!b || t === "") return true;
  b.addError = "";
  const op: Op = { kind: "add", temp: `n${++tempCounter}`, title: t };
  write(
    b,
    op,
    () => api.addCard("todo", t),
    reply => {
      const r = (reply ?? {}) as { id?: unknown; title?: unknown };
      const id = num(r.id, NaN);
      if (!Number.isFinite(id)) return;
      if (findCard({ todo: b.cols.todo.cards, doing: b.cols.doing.cards, done: b.cols.done.cards }, id)) return;
      b.cols.todo.cards = [...b.cols.todo.cards, { id, title: str(r.title, t), done: 0, total: 0 }];
    },
    msg => {
      b.addError = `add error: ${msg}`;
    },
    () => ({ cols: ["todo"] }),
  );
  return true;
}

export function boardRename(visit: number, title: string): boolean {
  const b = current(visit);
  const t = title.trim();
  if (!b || t === "" || b.selected === null) return true;
  const id = b.selected;
  if (!findCard(shownCols(b), id)) return true;
  b.renameError = "";
  b.errorCard = id;
  const op: Op = { kind: "rename", id, title: t };
  write(
    b,
    op,
    () => api.renameCard(id, t),
    reply => {
      const r = (reply ?? {}) as { title?: unknown };
      const col = baseColumnOf(b, id);
      if (!col) return;
      b.cols[col].cards = b.cols[col].cards.map(c => (c.id === id ? { ...c, title: str(r.title, t) } : c));
    },
    msg => {
      if (b.selected === id) {
        b.renameError = `rename error: ${msg}`;
        b.errorCard = id;
      }
    },
    () => ({ cols: [baseColumnOf(b, id)] }),
  );
  return true;
}

export function boardArchive(visit: number): boolean {
  const b = current(visit);
  if (!b || b.selected === null) return true;
  const id = b.selected;
  if (!findCard(shownCols(b), id)) return true;
  const fromCol = baseColumnOf(b, id);
  b.archiveError = "";
  b.selected = null;
  b.checklist = null;
  b.renameError = "";
  b.itemError = "";
  b.errorCard = null;
  const op: Op = { kind: "archive", id };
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
    () => ({ cols: [fromCol ?? baseColumnOf(b, id)] }),
  );
  return true;
}

export function boardToggle(visit: number, itemId: number): boolean {
  const b = current(visit);
  if (!b || b.selected === null) return true;
  const cl = b.checklist;
  const cardId = b.selected;
  if (!cl || cl.cardId !== cardId || cl.status !== "ok") return true;
  const item = shownItems(b).find(i => i.id === itemId && i.temp === null);
  if (!item) return true;
  const done = !item.done;
  b.itemError = "";
  b.errorCard = cardId;
  const op: Op = { kind: "toggle", cardId, itemId, done };
  write(
    b,
    op,
    () => api.toggleItem(cardId, itemId, done),
    () => {
      const list = b.checklist;
      let before = !done;
      if (list && list.cardId === cardId && list.status === "ok") {
        const known = list.items.find(i => i.id === itemId);
        if (known) before = known.done;
        list.items = list.items.map(i => (i.id === itemId ? { ...i, done } : i));
      }
      const delta = (done ? 1 : 0) - (before ? 1 : 0);
      const col = baseColumnOf(b, cardId);
      if (col && delta !== 0) {
        b.cols[col].cards = b.cols[col].cards.map(c =>
          c.id === cardId ? { ...c, done: Math.max(0, Math.min(c.total, c.done + delta)) } : c,
        );
      }
    },
    msg => {
      if (b.selected === cardId) {
        b.itemError = `item error: ${msg}`;
        b.errorCard = cardId;
      }
    },
    () => ({ cols: [baseColumnOf(b, cardId)], checklist: cardId }),
  );
  return true;
}

export function boardAddItem(visit: number, text: string): boolean {
  const b = current(visit);
  const t = text.trim();
  if (!b || t === "" || b.selected === null) return true;
  const cardId = b.selected;
  const cl = b.checklist;
  if (!cl || cl.cardId !== cardId || cl.status !== "ok") return true;
  b.itemError = "";
  b.errorCard = cardId;
  const op: Op = { kind: "addItem", cardId, temp: `t${++tempCounter}`, text: t };
  write(
    b,
    op,
    () => api.addItem(cardId, t),
    reply => {
      const r = (reply ?? {}) as { id?: unknown; text?: unknown; done?: unknown };
      const id = num(r.id, NaN);
      const doneNow = r.done === true;
      const list = b.checklist;
      if (list && list.cardId === cardId && Number.isFinite(id) && !list.items.some(i => i.id === id)) {
        list.items = [...list.items, { id, text: str(r.text, t), done: doneNow }];
      }
      const col = baseColumnOf(b, cardId);
      if (col) {
        b.cols[col].cards = b.cols[col].cards.map(c =>
          c.id === cardId ? { ...c, total: c.total + 1, done: c.done + (doneNow ? 1 : 0) } : c,
        );
      }
    },
    msg => {
      if (b.selected === cardId) {
        b.itemError = `item error: ${msg}`;
        b.errorCard = cardId;
      }
    },
    () => ({ cols: [baseColumnOf(b, cardId)], checklist: cardId }),
  );
  return true;
}

// ----------------------------------------------------------- the archive

function archiveSnapshot(a: Archive) {
  const rows = a.status === "ok" ? a.rows.filter(r => !a.restoring.includes(r.id)) : [];
  return {
    loading: a.status === "loading",
    failed: a.status === "error",
    error: a.status === "error" ? `archive error: ${a.error}` : "",
    rows: rows.map(r => ({ id: r.id, label: `#${r.id} ${r.title}` })),
    restoreError: a.restoreError,
  };
}

function loadArchive(a: Archive, background: boolean): void {
  const seq = ++seqCounter;
  const epoch = a.writeEpoch;
  a.seq = seq;
  if (!background) {
    a.status = "loading";
    a.error = "";
    changed();
  }
  call(() => api.fetchArchived()).then(
    list => {
      if (archive !== a || a.seq !== seq) return;
      let rows: { id: number; title: string }[];
      try {
        if (!Array.isArray(list)) throw new Error("bad reply from server");
        const seen = new Set<number>();
        rows = [];
        for (const raw of list as unknown[]) {
          if (!raw || typeof raw !== "object") continue;
          const r = raw as Record<string, unknown>;
          const id = num(r.id, NaN);
          if (!Number.isFinite(id) || seen.has(id)) continue;
          seen.add(id);
          rows.push({ id, title: str(r.title) });
        }
      } catch (e) {
        if (!background) {
          a.status = "error";
          a.error = message(e);
          changed();
        }
        return;
      }
      if (background && a.writeEpoch !== epoch) {
        a.dirty = true;
        flushArchive(a);
        return;
      }
      a.status = "ok";
      a.error = "";
      a.rows = rows;
      changed();
    },
    e => {
      if (archive !== a || a.seq !== seq) return;
      if (background) return;
      a.status = "error";
      a.error = message(e);
      changed();
    },
  );
}

function flushArchive(a: Archive): void {
  if (archive !== a || a.inflight > 0 || !a.dirty || a.status !== "ok") return;
  a.dirty = false;
  loadArchive(a, true);
}

export function archiveView(visit: number): ArchiveSnapshot {
  if (!archive || archive.visit !== visit) {
    const a: Archive = {
      visit,
      status: "loading",
      error: "",
      rows: [],
      restoring: [],
      inflight: 0,
      writeEpoch: 0,
      dirty: false,
      seq: 0,
      restoreError: "",
    };
    archive = a;
    loadArchive(a, false);
  }
  const a = archive;
  return live(() => archiveSnapshot(a)) as unknown as ArchiveSnapshot;
}

export function archiveRetry(visit: number): boolean {
  const a = archive;
  if (!a || a.visit !== visit || a.status === "loading") return true;
  loadArchive(a, false);
  return true;
}

export function archiveRestore(visit: number, id: number): boolean {
  const a = archive;
  if (!a || a.visit !== visit || a.status !== "ok") return true;
  if (a.restoring.includes(id) || !a.rows.some(r => r.id === id)) return true;
  a.restoreError = "";
  a.restoring = [...a.restoring, id];
  a.inflight++;
  a.writeEpoch++;
  changed();
  const settle = (ok: boolean, value: unknown) => {
    a.inflight--;
    a.restoring = a.restoring.filter(x => x !== id);
    if (archive !== a) return;
    if (ok) a.rows = a.rows.filter(r => r.id !== id);
    else a.restoreError = `restore error: ${message(value)}`;
    a.dirty = true;
    changed();
    flushArchive(a);
  };
  call(() => api.restoreCard(id)).then(r => settle(true, r), e => settle(false, e));
  return true;
}
