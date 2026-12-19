import * as api from "./api.js";
import type { Archived, Card, Column, Item } from "./api.js";

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const COLUMNS: Column[] = ["todo", "doing", "done"];
const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

type Attrs = { testid?: string; text?: string; cls?: string };
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Node[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs.testid) node.dataset.testid = attrs.testid;
  if (attrs.cls) node.className = attrs.cls;
  if (attrs.text !== undefined) node.textContent = attrs.text;
  for (const c of children) node.append(c);
  return node;
}
function button(testid: string, label: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const b = el("button", { testid, text: label });
  b.type = "button";
  b.disabled = disabled;
  b.addEventListener("click", onClick);
  return b;
}
function input(testid: string, placeholder: string, onEnter: () => void): HTMLInputElement {
  const i = el("input", { testid });
  i.type = "text";
  i.placeholder = placeholder;
  i.addEventListener("keydown", e => { if (e.key === "Enter") onEnter(); });
  return i;
}
function fill(slot: HTMLElement, ...children: Node[]) { slot.replaceChildren(...children); }

/**
 * Optimistic state: the last state the server confirmed (`base`) plus the writes made since, in the order they were
 * made. The screen shows every write that has not been declined. A declined write is dropped and the view recomputed,
 * so it reverts only its own effect, even when other writes are in flight. Accepted writes are folded into `base` once
 * every write before them has settled, so they keep applying in the order they were shown.
 */
type Op<S> = { id: number; apply: (s: S) => S; accepted: boolean };
class Optimistic<S> {
  private ops: Op<S>[] = [];
  private seq = 0;
  constructor(public base: S) {}
  view(): S { return this.ops.reduce((s, op) => op.apply(s), this.base); }
  push(apply: (s: S) => S): number { const id = ++this.seq; this.ops.push({ id, apply, accepted: false }); return id; }
  /** accept a write; `apply` replaces its effect with the server's answer */
  accept(id: number, apply?: (s: S) => S) {
    const op = this.ops.find(o => o.id === id);
    if (!op) return;
    op.accepted = true;
    if (apply) op.apply = apply;
    this.fold();
  }
  decline(id: number) { this.ops = this.ops.filter(o => o.id !== id); this.fold(); }
  /** replace the confirmed state (fresh data from the server) and keep the writes still in flight on top */
  rebase(update: (s: S) => S) { this.base = update(this.base); }
  private fold() {
    while (this.ops.length && this.ops[0].accepted) this.base = this.ops.shift()!.apply(this.base);
  }
}

/** a token that is invalidated when what started an async call is gone (page left, card deselected, re-asked) */
class Life {
  alive = true;
  end() { this.alive = false; }
}

// ---------------------------------------------------------------------------
// Board state
// ---------------------------------------------------------------------------

/** a card on screen; `pending` cards are adds the server has not answered (negative temp ids) */
type BoardCard = Card & { pending?: boolean };
type ColState = { status: "loading" | "error" | "ready"; error: string; cards: BoardCard[] };
type BoardState = Record<Column, ColState>;

function cloneBoard(s: BoardState): BoardState {
  return {
    todo: { ...s.todo, cards: s.todo.cards.slice() },
    doing: { ...s.doing, cards: s.doing.cards.slice() },
    done: { ...s.done, cards: s.done.cards.slice() },
  };
}
function locate(s: BoardState, id: number): { column: Column; index: number } | null {
  for (const column of COLUMNS) {
    const index = s[column].cards.findIndex(c => c.id === id);
    if (index >= 0) return { column, index };
  }
  return null;
}
function mapCard(s: BoardState, id: number, f: (c: BoardCard) => BoardCard): BoardState {
  const where = locate(s, id);
  if (!where) return s;
  const n = cloneBoard(s);
  n[where.column].cards[where.index] = f(n[where.column].cards[where.index]);
  return n;
}
const moveOp = (id: number, column: Column, index: number) => (s: BoardState): BoardState => {
  const where = locate(s, id);
  if (!where) return s;
  const n = cloneBoard(s);
  const [c] = n[where.column].cards.splice(where.index, 1);
  const list = n[column].cards;
  list.splice(Math.max(0, Math.min(index, list.length)), 0, c);
  return n;
};
const removeOp = (id: number) => (s: BoardState): BoardState => {
  const where = locate(s, id);
  if (!where) return s;
  const n = cloneBoard(s);
  n[where.column].cards.splice(where.index, 1);
  return n;
};
const appendOp = (column: Column, c: BoardCard) => (s: BoardState): BoardState => {
  if (locate(s, c.id)) return s;
  const n = cloneBoard(s);
  n[column].cards.push(c);
  return n;
};
const renameOp = (id: number, title: string) => (s: BoardState) => mapCard(s, id, c => ({ ...c, title }));
const countOp = (id: number, dDone: number, dTotal: number) => (s: BoardState) =>
  mapCard(s, id, c => ({ ...c, done: c.done + dDone, total: c.total + dTotal }));

// ---------------------------------------------------------------------------
// Checklist state
// ---------------------------------------------------------------------------

type ListItem = Item & { pending?: boolean };
type ListState = { status: "loading" | "error" | "ready"; error: string; items: ListItem[] };
const mapItem = (s: ListState, id: number, f: (i: ListItem) => ListItem): ListState =>
  ({ ...s, items: s.items.map(i => (i.id === id ? f(i) : i)) });

// ---------------------------------------------------------------------------
// Board page
// ---------------------------------------------------------------------------

function boardPage(root: HTMLElement, life: Life) {
  const board = new Optimistic<BoardState>({
    todo: { status: "loading", error: "", cards: [] },
    doing: { status: "loading", error: "", cards: [] },
    done: { status: "loading", error: "", cards: [] },
  });
  const fetchLives: Partial<Record<Column, Life>> = {};
  let tempSeq = 0;
  let moveError = "";
  let addError = "";
  let archiveError = "";

  // the selection and its detail
  let selected: number | null = null;
  let selLife = new Life();
  let checklist: Optimistic<ListState> | null = null;
  let renameError = "";
  let itemError = "";
  let detailParts: {
    root: HTMLElement; head: HTMLElement; where: HTMLElement; renameErr: HTMLElement;
    list: HTMLElement; progress: HTMLElement; itemErr: HTMLElement;
    titleInput: HTMLInputElement; itemInput: HTMLInputElement;
  } | null = null;

  // ---- layout (static parts are built once; dynamic slots are refilled by render) ----
  const moveErrSlot = el("div");
  const archiveErrSlot = el("div");
  const addErrSlot = el("div");
  const heads = {} as Record<Column, HTMLElement>;
  const lists = {} as Record<Column, HTMLElement>;
  const colEls = COLUMNS.map(column => {
    heads[column] = el("h2", { testid: `head-${column}` });
    lists[column] = el("div", { cls: "cards" });
    const col = el("section", { testid: `col-${column}`, cls: "column" }, heads[column], lists[column]);
    return col;
  });
  const newCard = input("new-card", "New card title", () => add());
  const addBox = el("div", { cls: "add" }, newCard, button("add-card", "add", () => add()), addErrSlot);
  const detail = el("aside", { testid: "detail", cls: "detail" });
  root.append(
    el("div", { cls: "errors" }, moveErrSlot, archiveErrSlot),
    el("div", { cls: "board" },
      el("div", { cls: "todo-wrap" }, colEls[0], addBox), colEls[1], colEls[2]),
    detail,
  );

  // ---- loading ----
  function load(column: Column) {
    fetchLives[column]?.end();
    const l = new Life();
    fetchLives[column] = l;
    board.rebase(s => ({ ...s, [column]: { status: "loading", error: "", cards: [] } }));
    render();
    api.fetchCards(column).then(
      cards => {
        if (!life.alive || !l.alive) return;
        board.rebase(s => ({ ...s, [column]: { status: "ready", error: "", cards } }));
        render();
      },
      e => {
        if (!life.alive || !l.alive) return;
        board.rebase(s => ({ ...s, [column]: { status: "error", error: message(e), cards: [] } }));
        render();
      },
    );
  }

  /**
   * Re-read a loaded column after the server declined a write to it: the board is shared, so a decline usually means
   * someone else changed it. The cards on screen stay until the fresh ones arrive; a failed re-read changes nothing.
   */
  function refresh(...columns: Column[]) {
    for (const column of new Set(columns)) {
      if (board.base[column].status !== "ready") continue;
      fetchLives[column]?.end();
      const l = new Life();
      fetchLives[column] = l;
      api.fetchCards(column).then(
        cards => {
          if (!life.alive || !l.alive) return;
          board.rebase(s => ({ ...s, [column]: { status: "ready", error: "", cards } }));
          render();
        },
        () => {},
      );
    }
  }
  const columnOf = (id: number): Column | null => locate(board.view(), id)?.column ?? null;

  // ---- board writes ----
  function move(id: number, column: Column, index: number) {
    moveError = "";
    const from = columnOf(id);
    const op = board.push(moveOp(id, column, index));
    render();
    api.moveCard(id, column, index).then(
      () => { if (!life.alive) return; board.accept(op); render(); },
      e => { if (!life.alive) return; board.decline(op); moveError = `move error: ${message(e)}`; render(); refresh(column, ...(from ? [from] : [])); },
    );
  }

  function add() {
    const title = newCard.value.trim();
    if (!title) return;
    addError = "";
    newCard.value = "";
    const temp = -++tempSeq;
    const op = board.push(appendOp("todo", { id: temp, title, done: 0, total: 0, pending: true }));
    render();
    api.addCard("todo", title).then(
      r => {
        if (!life.alive) return;
        board.accept(op, appendOp("todo", { id: r.id, title: r.title, done: 0, total: 0 }));
        render();
      },
      e => { if (!life.alive) return; board.decline(op); addError = `add error: ${message(e)}`; render(); refresh("todo"); },
    );
  }

  function archive(id: number) {
    archiveError = "";
    const from = columnOf(id);
    const op = board.push(removeOp(id));
    select(null);
    api.archiveCard(id).then(
      () => { if (!life.alive) return; board.accept(op); render(); },
      e => { if (!life.alive) return; board.decline(op); archiveError = `archive error: ${message(e)}`; render(); if (from) refresh(from); },
    );
  }

  function rename(id: number, title: string) {
    renameError = "";
    const sl = selLife;
    const op = board.push(renameOp(id, title));
    render();
    api.renameCard(id, title).then(
      r => { if (!life.alive) return; board.accept(op, renameOp(id, r.title)); render(); },
      e => {
        if (!life.alive) return;
        board.decline(op);
        if (sl.alive) renameError = `rename error: ${message(e)}`;
        render();
      },
    );
  }

  // ---- selection and checklist ----
  function select(id: number | null) {
    if (id === selected) return;
    selLife.end();
    selLife = new Life();
    selected = id;
    renameError = "";
    itemError = "";
    checklist = null;
    detailParts = null;
    if (id !== null) {
      const sl = selLife;
      const list = new Optimistic<ListState>({ status: "loading", error: "", items: [] });
      checklist = list;
      api.fetchChecklist(id).then(
        items => { if (!life.alive || !sl.alive) return; list.rebase(() => ({ status: "ready", error: "", items })); render(); },
        e => { if (!life.alive || !sl.alive) return; list.rebase(() => ({ status: "error", error: message(e), items: [] })); render(); },
      );
    }
    render();
  }

  function toggle(cardId: number, item: ListItem) {
    if (!checklist) return;
    itemError = "";
    const list = checklist;
    const sl = selLife;
    const done = !item.done;
    const op = list.push(s => mapItem(s, item.id, i => ({ ...i, done })));
    const cardOp = board.push(countOp(cardId, done ? 1 : -1, 0));
    render();
    api.toggleItem(cardId, item.id, done).then(
      r => {
        if (!life.alive) return;
        board.accept(cardOp);
        if (sl.alive) list.accept(op, s => mapItem(s, item.id, i => ({ ...i, done: r.done })));
        render();
      },
      e => {
        if (!life.alive) return;
        board.decline(cardOp);
        if (sl.alive) { list.decline(op); itemError = `item error: ${message(e)}`; }
        render();
      },
    );
  }

  function addItem(cardId: number, text: string) {
    if (!checklist) return;
    itemError = "";
    const list = checklist;
    const sl = selLife;
    const temp = -++tempSeq;
    const op = list.push(s => ({ ...s, items: [...s.items, { id: temp, text, done: false, pending: true }] }));
    const cardOp = board.push(countOp(cardId, 0, 1));
    render();
    api.addItem(cardId, text).then(
      r => {
        if (!life.alive) return;
        board.accept(cardOp, countOp(cardId, r.done ? 1 : 0, 1));
        if (sl.alive) list.accept(op, s => (s.items.some(i => i.id === r.id) ? s : { ...s, items: [...s.items, r] }));
        render();
      },
      e => {
        if (!life.alive) return;
        board.decline(cardOp);
        if (sl.alive) { list.decline(op); itemError = `item error: ${message(e)}`; }
        render();
      },
    );
  }

  // ---- render ----
  function render() {
    if (!life.alive) return;
    const view = board.view();
    const doingFull = view.doing.status === "ready" && view.doing.cards.length >= WIP_LIMIT;

    COLUMNS.forEach((column, ci) => {
      const col = view[column];
      heads[column].textContent = col.status === "ready" ? `${COLUMN_NAME[column]} (${col.cards.length})` : COLUMN_NAME[column];
      if (col.status === "loading") { fill(lists[column], el("div", { text: "loading" })); return; }
      if (col.status === "error") {
        fill(lists[column], el("div", { text: `error: ${col.error}` }), button(`retry-${column}`, "retry", () => load(column)));
        return;
      }
      const left = COLUMNS[ci - 1], right = COLUMNS[ci + 1];
      // cards still being added sit at the bottom and are not on the server yet: positions count only real cards
      const realCount = (to: Column) => view[to].cards.filter(x => !x.pending).length;
      fill(lists[column], ...col.cards.map((c, i) => {
        const row = el("div", { cls: "card-row" + (c.id === selected ? " selected" : "") });
        if (c.pending) {
          row.append(el("div", { testid: "card", cls: "card pending", text: `${c.title} (adding…)` }));
          return row;
        }
        const cardEl = el("div", { testid: "card", cls: "card", text: `#${c.id} ${c.title} · ${c.done}/${c.total}` });
        cardEl.addEventListener("click", () => select(c.id));
        row.append(cardEl);
        const target = (to: Column) => view[to].status === "ready";
        if (left) {
          const blocked = !target(left) || (left === "doing" && doingFull);
          row.append(button("left", "left", () => move(c.id, left, realCount(left)), blocked));
        }
        if (right) {
          const blocked = !target(right) || (right === "doing" && doingFull);
          row.append(button("right", "right", () => move(c.id, right, realCount(right)), blocked));
        }
        if (i > 0) row.append(button("up", "up", () => move(c.id, column, i - 1)));
        if (i < col.cards.length - 1 && !col.cards[i + 1].pending) {
          row.append(button("down", "down", () => move(c.id, column, i + 1)));
        }
        return row;
      }));
    });

    fill(moveErrSlot, ...(moveError ? [el("div", { testid: "move-error", cls: "error", text: moveError })] : []));
    fill(archiveErrSlot, ...(archiveError ? [el("div", { testid: "archive-error", cls: "error", text: archiveError })] : []));
    fill(addErrSlot, ...(addError ? [el("div", { testid: "add-error", cls: "error", text: addError })] : []));

    renderDetail(view);
  }

  function renderDetail(view: BoardState) {
    const where = selected === null ? null : locate(view, selected);
    if (selected === null || !where) {
      detailParts = null;
      fill(detail, el("p", { text: "select a card" }));
      return;
    }
    const id = selected;
    const c = view[where.column].cards[where.index];
    if (!detailParts) {
      const titleInput = input("title-input", "New title", () => doRename());
      const itemInput = input("item-input", "New item", () => doAddItem());
      const doRename = () => {
        const t = titleInput.value.trim();
        if (!t) return;
        titleInput.value = "";
        rename(id, t);
      };
      const doAddItem = () => {
        const t = itemInput.value.trim();
        if (!t) return;
        itemInput.value = "";
        addItem(id, t);
      };
      const parts = {
        root: el("div"),
        head: el("h3"),
        where: el("p"),
        renameErr: el("div", { cls: "error" }),
        list: el("div", { testid: "checklist" }),
        progress: el("div"),
        itemErr: el("div", { cls: "error" }),
        titleInput, itemInput,
      };
      parts.root.append(
        parts.head, parts.where,
        el("div", { cls: "row" }, titleInput, button("rename", "rename", doRename)), parts.renameErr,
        button("archive", "archive", () => archive(id)),
        parts.list, parts.progress,
        el("div", { cls: "row" }, itemInput, button("add-item", "add item", doAddItem)), parts.itemErr,
      );
      detailParts = parts;
      fill(detail, parts.root);
    }
    const p = detailParts;
    p.head.textContent = `#${c.id} ${c.title}`;
    p.where.textContent = `in ${COLUMN_NAME[where.column]}`;
    p.renameErr.textContent = renameError;
    p.itemErr.textContent = itemError;

    const list = checklist?.view();
    if (!list || list.status === "loading") {
      fill(p.list, el("div", { text: "loading checklist" }));
      fill(p.progress);
      p.progress.removeAttribute("data-testid");
      return;
    }
    if (list.status === "error") {
      fill(p.list, el("div", { text: `checklist error: ${list.error}` }));
      fill(p.progress);
      p.progress.removeAttribute("data-testid");
      return;
    }
    fill(p.list, ...list.items.map(item => {
      const row = el("div", { cls: "item-row" });
      row.append(el("span", { testid: "item", text: `[${item.done ? "x" : " "}] ${item.text}${item.pending ? " (adding…)" : ""}` }));
      if (!item.pending) row.append(button("toggle", "toggle", () => toggle(id, item)));
      return row;
    }));
    p.progress.dataset.testid = "progress";
    p.progress.textContent = `${list.items.filter(i => i.done).length}/${list.items.length} done`;
  }

  COLUMNS.forEach(load);
  render();
}

// ---------------------------------------------------------------------------
// Archive page
// ---------------------------------------------------------------------------

type ArchiveState = { status: "loading" | "error" | "ready"; error: string; cards: Archived[] };

function archivePage(root: HTMLElement, life: Life) {
  const state = new Optimistic<ArchiveState>({ status: "loading", error: "", cards: [] });
  let restoreError = "";
  const list = el("div", { testid: "archived" });
  const errSlot = el("div");
  root.append(el("h2", { text: "Archive" }), errSlot, list);

  function restore(id: number) {
    restoreError = "";
    const op = state.push(s => ({ ...s, cards: s.cards.filter(c => c.id !== id) }));
    render();
    api.restoreCard(id).then(
      () => { if (!life.alive) return; state.accept(op); render(); },
      e => { if (!life.alive) return; state.decline(op); restoreError = `restore error: ${message(e)}`; render(); },
    );
  }

  function render() {
    if (!life.alive) return;
    const s = state.view();
    fill(errSlot, ...(restoreError ? [el("div", { testid: "restore-error", cls: "error", text: restoreError })] : []));
    if (s.status === "loading") { fill(list, el("div", { text: "loading archive" })); return; }
    if (s.status === "error") { fill(list, el("div", { text: `archive error: ${s.error}` })); return; }
    fill(list, ...s.cards.map(c =>
      el("div", { cls: "archived-row" },
        el("span", { testid: "archived-card", text: `#${c.id} ${c.title}` }),
        button("restore", "restore", () => restore(c.id)))));
  }

  api.fetchArchived().then(
    cards => { if (!life.alive) return; state.rebase(() => ({ status: "ready", error: "", cards })); render(); },
    e => { if (!life.alive) return; state.rebase(() => ({ status: "error", error: message(e), cards: [] })); render(); },
  );
  render();
}

// ---------------------------------------------------------------------------
// App shell
// ---------------------------------------------------------------------------

export default function mount(target: HTMLElement | null) {
  let root = target;
  if (!root) { root = document.createElement("div"); document.body.append(root); }

  const style = document.createElement("style");
  style.textContent = `
    body { font-family: system-ui, sans-serif; margin: 16px; }
    .tabs button[aria-selected="true"] { font-weight: bold; }
    .board { display: flex; gap: 16px; align-items: flex-start; }
    .column { min-width: 220px; }
    .card-row { display: flex; gap: 4px; align-items: center; margin: 4px 0; }
    .card { cursor: pointer; padding: 4px 8px; border: 1px solid #ccc; border-radius: 4px; flex: 1; }
    .card-row.selected .card { border-color: #333; }
    .card.pending { opacity: .6; cursor: default; }
    .detail { margin-top: 16px; border-top: 1px solid #ccc; padding-top: 8px; }
    .error { color: #b00020; }
  `;
  document.head.append(style);

  const page = el("main");
  let life = new Life();
  let current: "board" | "archive" | null = null;
  const tabBoard = button("tab-board", "Board", () => open("board"));
  const tabArchive = button("tab-archive", "Archive", () => open("archive"));
  root.replaceChildren(el("nav", { cls: "tabs" }, tabBoard, tabArchive), page);

  function open(which: "board" | "archive") {
    if (which === current) return;
    current = which;
    life.end();
    life = new Life();
    page.replaceChildren();
    tabBoard.setAttribute("aria-selected", String(which === "board"));
    tabArchive.setAttribute("aria-selected", String(which === "archive"));
    if (which === "board") boardPage(page, life); else archivePage(page, life);
  }
  open("board");
}

