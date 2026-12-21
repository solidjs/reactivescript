import {
  addCard,
  addItem,
  archiveCard,
  fetchArchived,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  restoreCard,
  toggleItem,
} from "./api.js";
import type { Column } from "./api.js";

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

type Props = { testid?: string; text?: string; cls?: string };

function el(tag: string, p: Props = {}, kids: Node[] = []): HTMLElement {
  const e = document.createElement(tag);
  if (p.testid !== undefined) e.dataset.testid = p.testid;
  if (p.cls !== undefined) e.className = p.cls;
  if (p.text !== undefined) e.textContent = p.text;
  e.append(...kids);
  return e;
}

function button(text: string, testid: string | undefined, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  if (testid !== undefined) b.dataset.testid = testid;
  b.addEventListener("click", onClick);
  return b;
}

function input(testid: string, placeholder: string): HTMLInputElement {
  const i = document.createElement("input");
  i.type = "text";
  i.dataset.testid = testid;
  i.placeholder = placeholder;
  return i;
}

function onEnter(i: HTMLInputElement, fn: () => void): void {
  i.addEventListener("keydown", e => {
    if (e.key === "Enter") fn();
  });
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// ---------------------------------------------------------------------------
// Board page
// ---------------------------------------------------------------------------

const COLUMNS: Column[] = ["todo", "doing", "done"];
const LABEL: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type Dir = "left" | "right" | "up" | "down";

/** A card on the board. `id` is null while its add is in flight. `busy` counts operations in flight. */
interface CardM {
  id: number | null;
  title: string;
  done: number;
  total: number;
  adding: boolean;
  busy: number;
}

interface ColM {
  status: "loading" | "error" | "ready";
  error: string;
  cards: CardM[];
}

interface ItemM {
  id: number | null;
  text: string;
  done: boolean;
  adding: boolean;
  busy: number;
}

interface ChecklistM {
  cardId: number;
  status: "loading" | "error" | "ready";
  error: string;
  items: ItemM[];
}

interface Spot {
  card: CardM;
  col: Column;
  idx: number;
}

function startBoard(container: HTMLElement): () => void {
  let alive = true;

  const cols: Record<Column, ColM> = {
    todo: { status: "loading", error: "", cards: [] },
    doing: { status: "loading", error: "", cards: [] },
    done: { status: "loading", error: "", cards: [] },
  };
  let selected: number | null = null;
  let checklist: ChecklistM | null = null;
  let moveError = "";
  let addError = "";
  let archiveError = "";
  let renameError = "";
  let itemError = "";

  // --- static DOM -----------------------------------------------------------
  const moveErrEl = el("p", { testid: "move-error", cls: "error" });
  const archiveErrEl = el("p", { testid: "archive-error", cls: "error" });

  const heads = {} as Record<Column, HTMLElement>;
  const bodies = {} as Record<Column, HTMLElement>;
  for (const c of COLUMNS) {
    heads[c] = el("h2", { testid: `head-${c}` });
    bodies[c] = el("div", { testid: `col-${c}`, cls: "col-body" });
  }

  const newCard = input("new-card", "New card title");
  const addBtn = button("add", "add-card", addTodo);
  const addErrEl = el("p", { testid: "add-error", cls: "error" });
  onEnter(newCard, addTodo);

  const emptyEl = el("p", { text: "select a card", cls: "muted" });
  const titleEl = el("h3", { testid: "detail-title" });
  const columnEl = el("p", { testid: "detail-column" });
  const titleInput = input("title-input", "New title");
  const renameBtn = button("rename", "rename", renameClick);
  const archiveBtn = button("archive", "archive", archiveClick);
  onEnter(titleInput, renameClick);
  const renameErrEl = el("p", { testid: "rename-error", cls: "error" });
  const checklistEl = el("div", { testid: "checklist" });
  const progressEl = el("p", { testid: "progress" });
  const itemInput = input("item-input", "New item");
  const addItemBtn = button("add item", "add-item", addItemClick);
  onEnter(itemInput, addItemClick);
  const itemErrEl = el("p", { testid: "item-error", cls: "error" });

  const detailBody = el("div", { cls: "detail-body" }, [
    titleEl,
    columnEl,
    el("div", { cls: "row" }, [titleInput, renameBtn, archiveBtn]),
    renameErrEl,
    checklistEl,
    progressEl,
    el("div", { cls: "row" }, [itemInput, addItemBtn]),
    itemErrEl,
  ]);
  const detail = el("aside", { testid: "detail", cls: "detail" }, [emptyEl, detailBody]);

  const todoBox = el("section", { cls: "column" }, [
    heads.todo,
    bodies.todo,
    el("div", { cls: "add" }, [newCard, addBtn, addErrEl]),
  ]);
  const doingBox = el("section", { cls: "column" }, [heads.doing, bodies.doing]);
  const doneBox = el("section", { cls: "column" }, [heads.done, bodies.done]);

  const page = el("section", { testid: "board-page", cls: "board" }, [
    el("div", { cls: "errors" }, [moveErrEl, archiveErrEl]),
    el("div", { cls: "layout" }, [el("div", { cls: "columns" }, [todoBox, doingBox, doneBox]), detail]),
  ]);
  container.replaceChildren(page);

  // --- lookups --------------------------------------------------------------
  function find(id: number): Spot | null {
    for (const c of COLUMNS) {
      const idx = cols[c].cards.findIndex(k => k.id === id);
      if (idx >= 0) return { card: cols[c].cards[idx], col: c, idx };
    }
    return null;
  }

  function where(card: CardM): { col: Column; idx: number } | null {
    for (const c of COLUMNS) {
      const idx = cols[c].cards.indexOf(card);
      if (idx >= 0) return { col: c, idx };
    }
    return null;
  }

  // --- rendering ------------------------------------------------------------
  function render(): void {
    if (!alive) return;
    moveErrEl.textContent = moveError;
    archiveErrEl.textContent = archiveError;
    addErrEl.textContent = addError;
    addBtn.disabled = cols.todo.status !== "ready";
    for (const c of COLUMNS) renderColumn(c);
    renderDetail();
  }

  function renderColumn(c: Column): void {
    const col = cols[c];
    heads[c].textContent = col.status === "ready" ? `${LABEL[c]} (${col.cards.length})` : LABEL[c];
    const kids: Node[] = [];
    if (col.status === "loading") {
      kids.push(el("p", { text: "loading", cls: "muted" }));
    } else if (col.status === "error") {
      kids.push(el("p", { text: `error: ${col.error}`, cls: "error" }));
      kids.push(button("retry", `retry-${c}`, () => load(c)));
    } else {
      col.cards.forEach((_, i) => kids.push(cardRow(c, i)));
    }
    bodies[c].replaceChildren(...kids);
  }

  function cardRow(c: Column, i: number): HTMLElement {
    const col = cols[c];
    const card = col.cards[i];
    const isSelected = card.id !== null && card.id === selected;
    const label =
      card.id === null ? `${card.title} (adding…)` : `#${card.id} ${card.title} · ${card.done}/${card.total}`;
    const face = el("div", { testid: "card", text: label, cls: isSelected ? "card selected" : "card" });
    const row = el("div", { cls: "card-row" }, [face]);
    if (card.id !== null) {
      const id = card.id;
      face.addEventListener("click", () => select(id));
      const ci = COLUMNS.indexOf(c);
      const full = cols.doing.cards.length >= WIP_LIMIT;
      // The move buttons sit directly beside the card element, in the same row.
      if (ci > 0) {
        const prev = COLUMNS[ci - 1];
        row.append(moveButton(card, "left", prev === "doing" && full));
      }
      if (ci < COLUMNS.length - 1) {
        const next = COLUMNS[ci + 1];
        row.append(moveButton(card, "right", next === "doing" && full));
      }
      if (i > 0) row.append(moveButton(card, "up", false));
      if (i < col.cards.length - 1) row.append(moveButton(card, "down", false));
    }
    return row;
  }

  function moveButton(card: CardM, dir: Dir, disabled: boolean): HTMLButtonElement {
    const b = button(dir, dir, () => move(card, dir));
    b.disabled = disabled;
    return b;
  }

  function renderDetail(): void {
    const found = selected === null ? null : find(selected);
    emptyEl.hidden = found !== null;
    detailBody.hidden = found === null;
    if (found === null) return;
    titleEl.textContent = `#${found.card.id} ${found.card.title}`;
    columnEl.textContent = `in ${LABEL[found.col]}`;
    renameErrEl.textContent = renameError;
    itemErrEl.textContent = itemError;

    const cl = checklist;
    if (cl === null || cl.status === "loading") {
      checklistEl.replaceChildren(el("p", { text: "loading checklist", cls: "muted" }));
      progressEl.textContent = "";
      addItemBtn.disabled = true;
    } else if (cl.status === "error") {
      checklistEl.replaceChildren(el("p", { text: `checklist error: ${cl.error}`, cls: "error" }));
      progressEl.textContent = "";
      addItemBtn.disabled = true;
    } else {
      checklistEl.replaceChildren(...cl.items.map(item => itemRow(cl, item)));
      const done = cl.items.filter(i => i.done).length;
      progressEl.textContent = `${done}/${cl.items.length} done`;
      addItemBtn.disabled = false;
    }
  }

  function itemRow(cl: ChecklistM, item: ItemM): HTMLElement {
    const text =
      item.id === null ? `[ ] ${item.text} (adding…)` : `${item.done ? "[x]" : "[ ]"} ${item.text}`;
    const row = el("div", { cls: "item-row" }, [el("span", { testid: "item", text })]);
    if (item.id !== null) row.append(button("toggle", "toggle", () => toggle(cl, item)));
    return row;
  }

  // --- loading --------------------------------------------------------------
  function load(c: Column): void {
    const col = cols[c];
    col.status = "loading";
    col.error = "";
    render();
    fetchCards(c).then(
      list => {
        if (!alive) return;
        // Keep cards that are still being added or moved here, so a late answer does not drop them.
        const keep = col.cards.filter(k => k.adding || k.busy > 0);
        const fromServer: CardM[] = list
          .filter(s => !keep.some(k => k.id === s.id))
          .map(s => ({ id: s.id, title: s.title, done: s.done, total: s.total, adding: false, busy: 0 }));
        col.cards = [...fromServer, ...keep];
        col.status = "ready";
        render();
      },
      e => {
        if (!alive) return;
        col.status = "error";
        col.error = errMsg(e);
        render();
      },
    );
  }

  // --- moving ---------------------------------------------------------------
  function move(card: CardM, dir: Dir): void {
    const id = card.id;
    if (id === null) return;
    const here = where(card);
    if (!here) return;
    const ci = COLUMNS.indexOf(here.col);
    let to: Column = here.col;
    let at: number;
    if (dir === "left" || dir === "right") {
      const j = ci + (dir === "left" ? -1 : 1);
      if (j < 0 || j >= COLUMNS.length) return;
      to = COLUMNS[j];
      if (to === "doing" && cols.doing.cards.length >= WIP_LIMIT) return;
      at = cols[to].cards.length;
    } else {
      at = here.idx + (dir === "up" ? -1 : 1);
      if (at < 0 || at >= cols[here.col].cards.length) return;
    }

    moveError = "";
    cols[here.col].cards.splice(here.idx, 1);
    cols[to].cards.splice(at, 0, card);
    card.busy++;
    render();

    moveCard(id, to, at).then(
      () => {
        card.busy--;
      },
      e => {
        card.busy--;
        const now = where(card);
        if (now) {
          cols[now.col].cards.splice(now.idx, 1);
          const back = cols[here.col].cards;
          back.splice(Math.min(here.idx, back.length), 0, card);
        }
        moveError = `move error: ${errMsg(e)}`;
        render();
      },
    );
  }

  // --- adding ---------------------------------------------------------------
  function addTodo(): void {
    if (cols.todo.status !== "ready") return;
    const title = newCard.value.trim();
    if (title === "") return;
    addError = "";
    newCard.value = "";
    const card: CardM = { id: null, title, done: 0, total: 0, adding: true, busy: 1 };
    cols.todo.cards.push(card);
    render();

    addCard("todo", title).then(
      res => {
        card.id = res.id;
        card.adding = false;
        card.busy--;
        render();
      },
      e => {
        card.busy--;
        const w = where(card);
        if (w) cols[w.col].cards.splice(w.idx, 1);
        addError = `add error: ${errMsg(e)}`;
        render();
      },
    );
  }

  // --- selecting and the detail ---------------------------------------------
  function select(id: number): void {
    selected = id;
    renameError = "";
    itemError = "";
    titleInput.value = "";
    const cl: ChecklistM = { cardId: id, status: "loading", error: "", items: [] };
    checklist = cl;
    render();

    fetchChecklist(id).then(
      list => {
        if (!alive || checklist !== cl) return;
        cl.items = list.map(x => ({ id: x.id, text: x.text, done: x.done, adding: false, busy: 0 }));
        cl.status = "ready";
        render();
      },
      e => {
        if (!alive || checklist !== cl) return;
        cl.status = "error";
        cl.error = errMsg(e);
        render();
      },
    );
  }

  function renameClick(): void {
    const id = selected;
    if (id === null) return;
    const title = titleInput.value.trim();
    if (title === "") return;
    const f = find(id);
    if (!f) return;
    const card = f.card;
    const prev = card.title;
    renameError = "";
    titleInput.value = "";
    card.title = title;
    card.busy++;
    render();

    renameCard(id, title).then(
      () => {
        card.busy--;
      },
      e => {
        card.busy--;
        card.title = prev;
        if (selected === id) renameError = `rename error: ${errMsg(e)}`;
        render();
      },
    );
  }

  function archiveClick(): void {
    const id = selected;
    if (id === null) return;
    const f = find(id);
    if (!f) return;
    const spot = { col: f.col, idx: f.idx };
    const card = f.card;
    archiveError = "";
    selected = null;
    checklist = null;
    renameError = "";
    itemError = "";
    cols[spot.col].cards.splice(spot.idx, 1);
    render();

    archiveCard(id).then(
      () => {},
      e => {
        const back = cols[spot.col].cards;
        back.splice(Math.min(spot.idx, back.length), 0, card);
        archiveError = `archive error: ${errMsg(e)}`;
        render();
      },
    );
  }

  // --- checklist ------------------------------------------------------------
  function setDone(cardId: number, item: ItemM, done: boolean): void {
    if (item.done === done) return;
    item.done = done;
    const f = find(cardId);
    if (f) f.card.done += done ? 1 : -1;
  }

  function toggle(cl: ChecklistM, item: ItemM): void {
    const itemId = item.id;
    if (itemId === null) return;
    itemError = "";
    const next = !item.done;
    setDone(cl.cardId, item, next);
    item.busy++;
    render();

    toggleItem(cl.cardId, itemId, next).then(
      () => {
        item.busy--;
      },
      e => {
        item.busy--;
        setDone(cl.cardId, item, !next);
        if (checklist === cl) itemError = `item error: ${errMsg(e)}`;
        render();
      },
    );
  }

  function addItemClick(): void {
    const cl = checklist;
    if (cl === null || cl.status !== "ready") return;
    const text = itemInput.value.trim();
    if (text === "") return;
    itemError = "";
    itemInput.value = "";
    const item: ItemM = { id: null, text, done: false, adding: true, busy: 1 };
    cl.items.push(item);
    const f = find(cl.cardId);
    if (f) f.card.total += 1;
    render();

    addItem(cl.cardId, text).then(
      res => {
        item.id = res.id;
        item.adding = false;
        item.busy--;
        render();
      },
      e => {
        item.busy--;
        const at = cl.items.indexOf(item);
        if (at >= 0) cl.items.splice(at, 1);
        const g = find(cl.cardId);
        if (g) g.card.total -= 1;
        if (checklist === cl) itemError = `item error: ${errMsg(e)}`;
        render();
      },
    );
  }

  // start
  for (const c of COLUMNS) load(c);
  render();
  return () => {
    alive = false;
  };
}

// ---------------------------------------------------------------------------
// Archive page
// ---------------------------------------------------------------------------

interface ArchRow {
  id: number;
  title: string;
}

function startArchive(container: HTMLElement): () => void {
  let alive = true;
  let status: "loading" | "error" | "ready" = "loading";
  let error = "";
  let rows: ArchRow[] = [];
  let restoreError = "";

  const listEl = el("div", { testid: "archived", cls: "archived" });
  const restoreErrEl = el("p", { testid: "restore-error", cls: "error" });
  const page = el("section", { testid: "archive-page", cls: "archive-page" }, [
    el("h2", { text: "Archive" }),
    listEl,
    restoreErrEl,
  ]);
  container.replaceChildren(page);

  function render(): void {
    if (!alive) return;
    restoreErrEl.textContent = restoreError;
    const kids: Node[] = [];
    if (status === "loading") {
      kids.push(el("p", { text: "loading archive", cls: "muted" }));
    } else if (status === "error") {
      kids.push(el("p", { text: `archive error: ${error}`, cls: "error" }));
    } else {
      for (const r of rows) {
        kids.push(
          el("div", { cls: "row" }, [
            el("span", { testid: "archived-card", text: `#${r.id} ${r.title}` }),
            button("restore", "restore", () => restore(r)),
          ]),
        );
      }
    }
    listEl.replaceChildren(...kids);
  }

  function restore(r: ArchRow): void {
    const at = rows.indexOf(r);
    if (at < 0) return;
    restoreError = "";
    rows.splice(at, 1);
    render();

    restoreCard(r.id).then(
      () => {},
      e => {
        if (!alive) return;
        rows.splice(Math.min(at, rows.length), 0, r);
        restoreError = `restore error: ${errMsg(e)}`;
        render();
      },
    );
  }

  fetchArchived().then(
    list => {
      if (!alive) return;
      rows = list.map(x => ({ id: x.id, title: x.title }));
      status = "ready";
      render();
    },
    e => {
      if (!alive) return;
      status = "error";
      error = errMsg(e);
      render();
    },
  );
  render();
  return () => {
    alive = false;
  };
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

const CSS = `
[hidden] { display: none !important; }
body { margin: 0; font: 15px/1.4 system-ui, -apple-system, sans-serif; background: #f6f7f9; color: #1d2330; }
.tabs { display: flex; gap: 8px; padding: 12px 16px; border-bottom: 1px solid #d8dce5; background: #fff; }
.tabs button { padding: 6px 12px; border: 1px solid #d8dce5; border-radius: 6px; background: #fff; }
.tabs button.active { font-weight: 700; border-color: #3b6fd4; color: #3b6fd4; }
.page { padding: 16px; box-sizing: border-box; }
.layout { display: flex; gap: 16px; flex-wrap: wrap; align-items: flex-start; }
.columns { display: flex; gap: 12px; flex: 1 1 560px; flex-wrap: wrap; align-items: flex-start; }
.column { flex: 1 1 170px; min-width: 0; background: #eceef3; border-radius: 8px; padding: 8px; box-sizing: border-box; }
.column h2 { font-size: 16px; margin: 4px 4px 8px; }
.card-row { display: flex; gap: 4px; flex-wrap: wrap; align-items: center; background: #fff; border-radius: 6px; padding: 6px 8px; margin-bottom: 6px; box-shadow: 0 1px 1px rgba(0, 0, 0, 0.08); }
.card { flex: 1 1 100%; cursor: pointer; overflow-wrap: anywhere; }
.card.selected { font-weight: 700; color: #3b6fd4; }
.card-row button { font-size: 12px; }
.detail { flex: 1 1 280px; max-width: 420px; min-width: 0; background: #fff; border-radius: 8px; padding: 12px; box-sizing: border-box; min-height: 120px; }
.detail h3 { margin: 4px 0; overflow-wrap: anywhere; }
.row { display: flex; gap: 6px; flex-wrap: wrap; margin: 8px 0; align-items: center; }
.row input { flex: 1 1 140px; min-width: 0; padding: 4px 6px; }
.add { margin-top: 6px; }
.add input { width: 100%; box-sizing: border-box; padding: 4px 6px; margin-bottom: 4px; }
.item-row { display: flex; gap: 8px; align-items: center; justify-content: space-between; margin: 4px 0; }
.archive-page { max-width: 560px; }
.archived .row { justify-content: space-between; background: #fff; border-radius: 6px; padding: 6px 8px; margin: 6px 0; }
.error { color: #b3261e; }
.muted { color: #6b7385; }
button { cursor: pointer; }
button:disabled { opacity: 0.4; cursor: not-allowed; }
@media (max-width: 600px) { .page { padding: 12px; } .detail { max-width: none; } }
`;

export default function mount(root: HTMLElement): void {
  if (!document.getElementById("sprint-board-style")) {
    const style = el("style", { text: CSS });
    style.id = "sprint-board-style";
    document.head.append(style);
  }

  const boardTab = button("Board", "tab-board", () => show("board"));
  const archiveTab = button("Archive", "tab-archive", () => show("archive"));
  const host = el("main", { cls: "page" });

  let current: "board" | "archive" | null = null;
  let stop: (() => void) | null = null;

  // Leaving a page discards it: the next visit starts it afresh.
  function show(which: "board" | "archive"): void {
    if (which === current) return;
    if (stop) stop();
    current = which;
    stop = which === "board" ? startBoard(host) : startArchive(host);
    boardTab.classList.toggle("active", which === "board");
    archiveTab.classList.toggle("active", which === "archive");
  }

  root.replaceChildren(el("nav", { cls: "tabs" }, [boardTab, archiveTab]), host);
  show("board");
}
