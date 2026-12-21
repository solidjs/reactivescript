import {
  addCard,
  addItem,
  archiveCard,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  toggleItem,
  type Card,
  type Column,
  type Item,
} from "./api.js";
import { button, el, errMsg, input, setText, showMessage, type Page } from "./dom.js";

const COLS: readonly Column[] = ["todo", "doing", "done"];
const NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type Status = "loading" | "error" | "ready";

/** One column as the server last told it. */
interface ColState {
  status: Status;
  cards: Card[];
  error: string;
  /** the newest fetch; answers to older ones are dropped */
  token: number;
  /** a background refresh is in flight */
  silent: boolean;
}

/** A card as shown: server state with the pending writes laid over it. */
type ShownCard = Card & { pending?: boolean };

/** Board writes sent to the server and not yet answered. */
type BoardOp =
  | { k: "move"; op: number; id: number; to: Column; index: number }
  | { k: "add"; op: number; title: string }
  | { k: "archive"; op: number; id: number }
  | { k: "rename"; op: number; id: number; title: string };

type ItemOp =
  | { k: "toggle"; op: number; itemId: number; done: boolean; prev: boolean }
  | { k: "add"; op: number; text: string };

type ShownItem = Item & { pending?: boolean };

/** One card's checklist as the server last told it, plus its unanswered writes. */
interface Checklist {
  status: Status;
  items: Item[];
  error: string;
  token: number;
  silent: boolean;
  ops: ItemOp[];
  writes: number;
}

type Dir = "left" | "right" | "up" | "down";

const isColumn = (v: unknown): v is Column => v === "todo" || v === "doing" || v === "done";

export function createBoard(): Page {
  let alive = true;
  let seq = 0;

  const cols = {} as Record<Column, ColState>;
  for (const c of COLS) cols[c] = { status: "loading", cards: [], error: "", token: 0, silent: false };
  const ops: BoardOp[] = [];
  let writes = 0;
  const lists = new Map<number, Checklist>();
  let selected: number | null = null;
  let lastSelectedTitle = "";

  let moveError = "";
  let addError = "";
  let archiveError = "";
  let renameError = "";
  let itemError = "";

  const drop = <T extends { op: number }>(list: T[], op: T): void => {
    const i = list.indexOf(op);
    if (i >= 0) list.splice(i, 1);
  };

  // ---------- reading the server ----------

  function loadColumn(c: Column, silent: boolean): void {
    const s = cols[c];
    const token = ++s.token;
    s.silent = silent;
    if (!silent) {
      s.status = "loading";
      s.error = "";
    }
    fetchCards(c).then(
      cards => {
        if (!alive || s.token !== token) return;
        s.status = "ready";
        s.cards = cards.map(x => ({ ...x }));
        s.error = "";
        s.silent = false;
        pruneSelection();
        render();
      },
      err => {
        if (!alive || s.token !== token) return;
        s.silent = false;
        // A failed background refresh keeps what is on screen.
        if (s.status !== "ready") {
          s.status = "error";
          s.error = errMsg(err);
        }
        render();
      },
    );
  }

  function checklistOf(id: number): Checklist {
    let cl = lists.get(id);
    if (!cl) {
      cl = { status: "loading", items: [], error: "", token: 0, silent: false, ops: [], writes: 0 };
      lists.set(id, cl);
    }
    return cl;
  }

  function loadChecklist(id: number, silent: boolean): void {
    const cl = checklistOf(id);
    const token = ++cl.token;
    cl.silent = silent;
    if (!silent) {
      cl.status = "loading";
      cl.items = [];
      cl.error = "";
    }
    fetchChecklist(id).then(
      items => {
        if (!alive || cl.token !== token) return;
        cl.status = "ready";
        cl.items = items.map(x => ({ ...x }));
        cl.error = "";
        cl.silent = false;
        render();
      },
      err => {
        if (!alive || cl.token !== token) return;
        cl.silent = false;
        if (cl.status !== "ready") {
          cl.status = "error";
          cl.error = errMsg(err);
        }
        render();
      },
    );
  }

  // Writes and refreshes: a background refresh that was asked before a write started may or may not include it, so
  // it is dropped; once no writes are out, everything is asked again, so the board catches up with the server
  // (including what other people changed).
  function writeStart(): void {
    writes++;
    for (const c of COLS) {
      const s = cols[c];
      if (s.silent && s.status !== "loading") {
        s.token++;
        s.silent = false;
      }
    }
  }

  function writeEnd(): void {
    writes--;
    if (writes === 0 && alive) for (const c of COLS) loadColumn(c, true);
  }

  function itemWriteStart(cl: Checklist): void {
    cl.writes++;
    if (cl.silent && cl.status !== "loading") {
      cl.token++;
      cl.silent = false;
    }
    writeStart();
  }

  function itemWriteEnd(cl: Checklist, cardId: number): void {
    cl.writes--;
    if (cl.writes === 0 && alive && selected === cardId) loadChecklist(cardId, true);
    writeEnd();
  }

  // ---------- what is shown ----------

  function find(v: Record<Column, ShownCard[]>, id: number): { col: Column; idx: number } | null {
    for (const c of COLS) {
      const idx = v[c].findIndex(x => x.id === id && !x.pending);
      if (idx >= 0) return { col: c, idx };
    }
    return null;
  }

  function baseCard(id: number): Card | undefined {
    for (const c of COLS) {
      const card = cols[c].cards.find(x => x.id === id);
      if (card) return card;
    }
    return undefined;
  }

  /** what an item's done was before the unanswered toggles, as far as we know */
  function baseDone(cl: Checklist, itemId: number): boolean | undefined {
    const item = cl.status === "ready" ? cl.items.find(i => i.id === itemId) : undefined;
    if (item) return item.done;
    const first = cl.ops.find(o => o.k === "toggle" && o.itemId === itemId);
    return first && first.k === "toggle" ? first.prev : undefined;
  }

  function checklistDelta(cl: Checklist): { done: number; total: number } {
    const last = new Map<number, boolean>();
    let total = 0;
    for (const o of cl.ops) {
      if (o.k === "toggle") last.set(o.itemId, o.done);
      else total++;
    }
    let done = 0;
    for (const [itemId, now] of last) {
      const before = baseDone(cl, itemId);
      if (before !== undefined) done += (now ? 1 : 0) - (before ? 1 : 0);
    }
    return { done, total };
  }

  function view(): Record<Column, ShownCard[]> {
    const v = {} as Record<Column, ShownCard[]>;
    for (const c of COLS) v[c] = cols[c].cards.map(x => ({ ...x }));
    const titles = new Map<number, string>();
    const adding: ShownCard[] = [];
    for (const o of ops) {
      if (o.k === "move") {
        const f = find(v, o.id);
        if (!f) continue;
        const [card] = v[f.col].splice(f.idx, 1);
        v[o.to].splice(Math.min(Math.max(o.index, 0), v[o.to].length), 0, card);
      } else if (o.k === "archive") {
        const f = find(v, o.id);
        if (f) v[f.col].splice(f.idx, 1);
      } else if (o.k === "rename") {
        titles.set(o.id, o.title);
      } else {
        adding.push({ id: -o.op, title: o.title, done: 0, total: 0, pending: true });
      }
    }
    for (const c of COLS) {
      for (const card of v[c]) {
        const t = titles.get(card.id);
        if (t !== undefined) card.title = t;
        const cl = lists.get(card.id);
        if (cl && cl.ops.length) {
          const d = checklistDelta(cl);
          card.done += d.done;
          card.total += d.total;
        }
      }
    }
    v.todo.push(...adding);
    return v;
  }

  function shownItems(cl: Checklist): ShownItem[] {
    const items: ShownItem[] = cl.items.map(i => ({ ...i }));
    const adding: ShownItem[] = [];
    for (const o of cl.ops) {
      if (o.k === "toggle") {
        const it = items.find(i => i.id === o.itemId);
        if (it) it.done = o.done;
      } else {
        adding.push({ id: -o.op, text: o.text, done: false, pending: true });
      }
    }
    return [...items, ...adding];
  }

  const realCount = (cards: ShownCard[]): number => cards.filter(c => !c.pending).length;

  /** a card that the server no longer has (someone else archived it) cannot stay selected */
  function pruneSelection(): void {
    if (selected === null) return;
    if (!COLS.every(c => cols[c].status === "ready")) return;
    const id = selected;
    if (ops.some(o => o.k !== "add" && o.id === id)) return;
    if (!find(view(), id)) deselect();
  }

  // ---------- actions ----------

  function doMove(id: number, dir: Dir): void {
    const v = view();
    const f = find(v, id);
    if (!f) return;
    let to: Column = f.col;
    let index: number;
    if (dir === "up") {
      if (f.idx === 0) return;
      index = f.idx - 1;
    } else if (dir === "down") {
      if (f.idx >= realCount(v[f.col]) - 1) return;
      index = f.idx + 1;
    } else {
      const i = COLS.indexOf(f.col) + (dir === "left" ? -1 : 1);
      if (i < 0 || i >= COLS.length) return;
      to = COLS[i];
      if (cols[to].status !== "ready") return;
      if (to === "doing" && realCount(v.doing) >= WIP_LIMIT) return;
      index = realCount(v[to]);
    }
    moveError = "";
    const op: BoardOp = { k: "move", op: ++seq, id, to, index };
    ops.push(op);
    writeStart();
    render();
    moveCard(id, to, index).then(
      res => {
        if (!alive) return;
        drop(ops, op);
        // Lay the accepted move into the server state, where the server says it put the card.
        const column = res && isColumn(res.column) ? res.column : to;
        const at = res && typeof res.index === "number" ? res.index : index;
        for (const c of COLS) {
          const i = cols[c].cards.findIndex(x => x.id === id);
          if (i >= 0) {
            const [card] = cols[c].cards.splice(i, 1);
            const list = cols[column].cards;
            list.splice(Math.min(Math.max(at, 0), list.length), 0, card);
            break;
          }
        }
        writeEnd();
        render();
      },
      err => {
        if (!alive) return;
        drop(ops, op);
        moveError = `move error: ${errMsg(err)}`;
        writeEnd();
        render();
      },
    );
  }

  function doAddCard(): void {
    const title = newCard.value.trim();
    if (!title) return;
    newCard.value = "";
    addError = "";
    const op: BoardOp = { k: "add", op: ++seq, title };
    ops.push(op);
    writeStart();
    render();
    addCard("todo", title).then(
      res => {
        if (!alive) return;
        drop(ops, op);
        if (res && typeof res.id === "number" && !baseCard(res.id)) {
          cols.todo.cards.push({ id: res.id, title: typeof res.title === "string" ? res.title : title, done: 0, total: 0 });
        }
        writeEnd();
        render();
      },
      err => {
        if (!alive) return;
        drop(ops, op);
        addError = `add error: ${errMsg(err)}`;
        writeEnd();
        render();
      },
    );
  }

  function doRename(): void {
    const id = selected;
    const title = titleInput.value.trim();
    if (id === null || !title) return;
    renameError = "";
    const op: BoardOp = { k: "rename", op: ++seq, id, title };
    ops.push(op);
    writeStart();
    render();
    renameCard(id, title).then(
      res => {
        if (!alive) return;
        drop(ops, op);
        const card = baseCard(id);
        if (card) card.title = res && typeof res.title === "string" ? res.title : title;
        writeEnd();
        render();
      },
      err => {
        if (!alive) return;
        drop(ops, op);
        if (selected === id) renameError = `rename error: ${errMsg(err)}`;
        writeEnd();
        render();
      },
    );
  }

  function doArchive(): void {
    const id = selected;
    if (id === null) return;
    archiveError = "";
    deselect();
    const op: BoardOp = { k: "archive", op: ++seq, id };
    ops.push(op);
    writeStart();
    render();
    archiveCard(id).then(
      () => {
        if (!alive) return;
        drop(ops, op);
        for (const c of COLS) cols[c].cards = cols[c].cards.filter(x => x.id !== id);
        writeEnd();
        render();
      },
      err => {
        if (!alive) return;
        drop(ops, op);
        archiveError = `archive error: ${errMsg(err)}`;
        writeEnd();
        render();
      },
    );
  }

  function doToggle(itemId: number): void {
    const cardId = selected;
    if (cardId === null) return;
    const cl = lists.get(cardId);
    if (!cl || cl.status !== "ready") return;
    const item = shownItems(cl).find(i => i.id === itemId && !i.pending);
    if (!item) return;
    itemError = "";
    const op: ItemOp = { k: "toggle", op: ++seq, itemId, done: !item.done, prev: item.done };
    cl.ops.push(op);
    itemWriteStart(cl);
    render();
    toggleItem(cardId, itemId, op.done).then(
      res => {
        if (!alive) return;
        const before = baseDone(cl, itemId) ?? op.prev;
        drop(cl.ops, op);
        const now = res && typeof res.done === "boolean" ? res.done : op.done;
        const base = cl.items.find(i => i.id === itemId);
        if (base) base.done = now;
        const card = baseCard(cardId);
        if (card) card.done += (now ? 1 : 0) - (before ? 1 : 0);
        itemWriteEnd(cl, cardId);
        render();
      },
      err => {
        if (!alive) return;
        drop(cl.ops, op);
        if (selected === cardId) itemError = `item error: ${errMsg(err)}`;
        itemWriteEnd(cl, cardId);
        render();
      },
    );
  }

  function doAddItem(): void {
    const cardId = selected;
    const text = itemInput.value.trim();
    if (cardId === null || !text) return;
    const cl = lists.get(cardId);
    if (!cl || cl.status !== "ready") return;
    itemInput.value = "";
    itemError = "";
    const op: ItemOp = { k: "add", op: ++seq, text };
    cl.ops.push(op);
    itemWriteStart(cl);
    render();
    addItem(cardId, text).then(
      res => {
        if (!alive) return;
        drop(cl.ops, op);
        const item: Item = {
          id: res && typeof res.id === "number" ? res.id : -op.op,
          text: res && typeof res.text === "string" ? res.text : text,
          done: !!(res && res.done),
        };
        if (cl.status === "ready" && !cl.items.some(i => i.id === item.id)) cl.items.push(item);
        const card = baseCard(cardId);
        if (card) {
          card.total += 1;
          if (item.done) card.done += 1;
        }
        itemWriteEnd(cl, cardId);
        render();
      },
      err => {
        if (!alive) return;
        drop(cl.ops, op);
        if (selected === cardId) itemError = `item error: ${errMsg(err)}`;
        itemWriteEnd(cl, cardId);
        render();
      },
    );
  }

  function select(id: number): void {
    if (selected === id) return;
    selected = id;
    renameError = "";
    itemError = "";
    titleInput.value = "";
    itemInput.value = "";
    loadChecklist(id, false);
    render();
  }

  function deselect(): void {
    selected = null;
    renameError = "";
    itemError = "";
    titleInput.value = "";
    itemInput.value = "";
  }

  // ---------- the DOM ----------

  const root = el("section", { cls: "board-page" });
  const notices = el("div", { cls: "notices" });
  const moveErrorEl = el("p", { testid: "move-error", cls: "error" });
  const archiveErrorEl = el("p", { testid: "archive-error", cls: "error" });
  moveErrorEl.setAttribute("role", "alert");
  archiveErrorEl.setAttribute("role", "alert");

  const columnsEl = el("div", { cls: "columns" });
  const heads = {} as Record<Column, HTMLElement>;
  const bodies = {} as Record<Column, HTMLElement>;
  const newCard = input("new-card", "New card title", doAddCard);
  const addCardBtn = button("add-card", "add", doAddCard, "btn primary");
  const addErrorEl = el("p", { testid: "add-error", cls: "error" });
  const addForm = el("div", { cls: "add-row" }, newCard, addCardBtn);
  const todoFoot = el("div", { cls: "col-foot" }, addForm);
  for (const c of COLS) {
    heads[c] = el("h2", { testid: `head-${c}`, cls: "col-head", text: NAME[c] });
    bodies[c] = el("div", { cls: "col-body" });
    const col = el("section", { testid: `col-${c}`, cls: "column" }, heads[c], bodies[c]);
    if (c === "todo") col.append(todoFoot);
    columnsEl.append(col);
  }

  const detail = el("aside", { testid: "detail", cls: "detail" });
  const emptyDetail = el("p", { cls: "muted", text: "select a card" });
  const detailTitle = el("h2", { cls: "detail-title" });
  const detailCol = el("p", { cls: "muted" });
  const titleInput = input("title-input", "New title", doRename);
  const renameBtn = button("rename", "rename", doRename);
  const archiveBtn = button("archive", "archive", doArchive, "btn danger");
  const renameErrorEl = el("p", { cls: "error" });
  const checklistEl = el("div", { testid: "checklist", cls: "checklist" });
  const progressEl = el("p", { testid: "progress", cls: "progress" });
  const itemInput = input("item-input", "New checklist item", doAddItem);
  const addItemBtn = button("add-item", "add item", doAddItem);
  const itemErrorEl = el("p", { cls: "error" });
  const renameRow = el("div", { cls: "add-row" }, titleInput, renameBtn);
  const progressSlot = el("div");
  const itemRow = el("div", { cls: "add-row" }, itemInput, addItemBtn);
  const itemErrorSlot = el("div");
  const renameErrorSlot = el("div");
  const selectedDetail = el(
    "div",
    { cls: "detail-inner" },
    detailTitle,
    detailCol,
    renameRow,
    renameErrorSlot,
    el("div", { cls: "actions" }, archiveBtn),
    el("h3", { cls: "sub", text: "Checklist" }),
    checklistEl,
    progressSlot,
    itemRow,
    itemErrorSlot,
  );

  root.append(notices, el("div", { cls: "board-layout" }, columnsEl, detail));

  function renderCard(card: ShownCard, c: Column, idx: number, v: Record<Column, ShownCard[]>): HTMLElement {
    const row = el("li", { cls: "card-row" });
    if (card.pending) {
      row.classList.add("pending");
      row.append(el("div", { testid: "card", cls: "card", text: `${card.title} (adding…)` }));
      return row;
    }
    const face = el("div", { testid: "card", cls: "card", text: `#${card.id} ${card.title} · ${card.done}/${card.total}` });
    face.tabIndex = 0;
    face.setAttribute("role", "button");
    if (selected === card.id) {
      row.classList.add("selected");
      face.setAttribute("aria-pressed", "true");
    }
    face.addEventListener("click", () => select(card.id));
    face.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        select(card.id);
      }
    });
    row.append(face);
    const moves = el("div", { cls: "moves" });
    const ci = COLS.indexOf(c);
    const real = realCount(v[c]);
    const doingFull = realCount(v.doing) >= WIP_LIMIT;
    const mk = (dir: Dir, label: string, target: Column | null) => {
      const b = button(dir, label, () => doMove(card.id, dir), "btn small");
      b.setAttribute("aria-label", `move #${card.id} ${dir}`);
      if (target && target !== c && (cols[target].status !== "ready" || (target === "doing" && doingFull))) b.disabled = true;
      moves.append(b);
    };
    if (ci > 0) mk("left", "left", COLS[ci - 1]);
    if (ci < COLS.length - 1) mk("right", "right", COLS[ci + 1]);
    if (idx > 0) mk("up", "up", null);
    if (idx < real - 1) mk("down", "down", null);
    row.append(moves);
    return row;
  }

  function renderColumns(v: Record<Column, ShownCard[]>): void {
    for (const c of COLS) {
      const s = cols[c];
      setText(heads[c], s.status === "ready" ? `${NAME[c]} (${v[c].length})` : NAME[c]);
      const body = bodies[c];
      const nodes: Node[] = [];
      if (s.status === "loading") {
        nodes.push(el("p", { cls: "muted", text: "loading" }));
      } else if (s.status === "error") {
        nodes.push(
          el("div", { cls: "col-error" }, el("p", { cls: "error", text: `error: ${s.error}` }), button(`retry-${c}`, "retry", () => {
            loadColumn(c, false);
            render();
          })),
        );
      }
      const shown = s.status === "ready" ? v[c] : v[c].filter(x => x.pending);
      if (shown.length) {
        const list = el("ul", { cls: "cards" });
        shown.forEach((card, i) => list.append(renderCard(card, c, i, v)));
        nodes.push(list);
      } else if (s.status === "ready") {
        nodes.push(el("p", { cls: "muted empty", text: "no cards" }));
      }
      body.replaceChildren(...nodes);
    }
    showMessage(todoFoot, addErrorEl, addError);
  }

  function renderDetail(v: Record<Column, ShownCard[]>): void {
    if (selected === null) {
      if (detail.firstChild !== emptyDetail || detail.childNodes.length !== 1) detail.replaceChildren(emptyDetail);
      return;
    }
    if (detail.firstChild !== selectedDetail) detail.replaceChildren(selectedDetail);
    const f = find(v, selected);
    const card = f ? v[f.col][f.idx] : undefined;
    if (card) lastSelectedTitle = card.title;
    setText(detailTitle, `#${selected} ${card ? card.title : lastSelectedTitle}`);
    setText(detailCol, f ? `in ${NAME[f.col]}` : "");
    showMessage(renameErrorSlot, renameErrorEl, renameError);

    const cl = checklistOf(selected);
    const nodes: Node[] = [];
    if (cl.status === "loading") nodes.push(el("p", { cls: "muted", text: "loading checklist" }));
    else if (cl.status === "error") nodes.push(el("p", { cls: "error", text: `checklist error: ${cl.error}` }));
    let progress = "";
    if (cl.status === "ready") {
      const items = shownItems(cl);
      const list = el("ul", { cls: "items" });
      for (const it of items) {
        const row = el("li", { cls: "item-row" });
        const mark = it.done ? "[x]" : "[ ]";
        row.append(el("span", { testid: "item", cls: "item", text: `${mark} ${it.text}${it.pending ? " (adding…)" : ""}` }));
        if (it.pending) row.classList.add("pending");
        else {
          const id = it.id;
          const b = button("toggle", "toggle", () => doToggle(id), "btn small");
          b.setAttribute("aria-label", `toggle ${it.text}`);
          row.append(b);
        }
        list.append(row);
      }
      if (items.length) nodes.push(list);
      else nodes.push(el("p", { cls: "muted empty", text: "no items" }));
      progress = `${items.filter(i => i.done).length}/${items.length} done`;
    }
    checklistEl.replaceChildren(...nodes);
    showMessage(progressSlot, progressEl, progress);
    addItemBtn.disabled = cl.status !== "ready";
    showMessage(itemErrorSlot, itemErrorEl, itemError);
  }

  function render(): void {
    if (!alive) return;
    const v = view();
    showMessage(notices, moveErrorEl, moveError, archiveErrorEl.parentNode === notices ? archiveErrorEl : null);
    showMessage(notices, archiveErrorEl, archiveError);
    renderColumns(v);
    renderDetail(v);
  }

  for (const c of COLS) loadColumn(c, false);
  render();

  return {
    root,
    dispose() {
      alive = false;
    },
  };
}
