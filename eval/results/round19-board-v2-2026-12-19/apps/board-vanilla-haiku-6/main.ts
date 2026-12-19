// Sprint board: plain TypeScript, no framework. The backend is ./api.js (given, unchanged; typed by ./api.d.ts).
import {
  fetchCards, moveCard, renameCard, addCard, archiveCard,
  fetchChecklist, toggleItem, addItem, fetchArchived, restoreCard,
} from "./api.js";

type Col = "todo" | "doing" | "done";
type Dir = "left" | "right" | "up" | "down";
type Attrs = Record<string, unknown>;

type Card = { id: number | null; title: string; done: number; total: number; col: Col; adding: boolean };
type Item = { id: number | null; text: string; done: boolean; pending: boolean };
type Checklist = { card: Card; status: "loading" | "ok" | "error"; error: string; items: Item[] };
type ColState = {
  status: "loading" | "ok" | "error";
  error: string;
  cards: Card[];
  els: { head: HTMLElement; body: HTMLElement };
};
type BoardEls = {
  newInput: HTMLInputElement;
  addBtn: HTMLButtonElement;
  addErr: HTMLElement;
  detail: HTMLElement;
  moveErr: HTMLElement;
  archErr: HTMLElement;
};
type BoardPage = {
  alive: boolean;
  name: string;
  cols: Record<Col, ColState>;
  selected: Card | null;
  checklist: Checklist | null;
  titleDraft: string;
  itemDraft: string;
  addError: string;
  moveError: string;
  archiveError: string;
  renameError: string;
  itemError: string;
  els: BoardEls;
};
type ArchivedRow = { id: number; title: string };
type ArchivePage = {
  alive: boolean;
  name: string;
  status: "loading" | "ok" | "error";
  error: string;
  rows: ArchivedRow[];
  restoreError: string;
  els: { list: HTMLElement; restoreErr: HTMLElement };
};

const COLS: Col[] = ["todo", "doing", "done"];
const NAME: Record<Col, string> = { todo: "To do", doing: "Doing", done: "Done" };
const DOING_LIMIT = 3;
const STEP: Record<"left" | "right", number> = { left: -1, right: 1 };

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** small element helper: `text` is set as text, never as HTML */
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...kids: (Node | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "text") el.textContent = String(v);
    else if (k === "class") el.className = String(v);
    else if (k === "testid") el.dataset.testid = String(v);
    else if (k === "on") for (const [ev, fn] of Object.entries(v as Record<string, EventListener>)) el.addEventListener(ev, fn);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const kid of kids) if (kid) el.append(kid);
  return el;
}

import "./style.css";

/** the element the open page is rendered into, and the two tab buttons; set by mount() */
let pageEl: HTMLElement = document.createElement("main");
let tabButtons: Record<"board" | "archive", HTMLButtonElement> | null = null;

/** mounts the app into `root`: a tab bar, then the open page */
export default function mount(root: HTMLElement): void {
  const boardTab = h("button", { type: "button", testid: "tab-board", text: "Board" });
  const archiveTab = h("button", { type: "button", testid: "tab-archive", text: "Archive" });
  tabButtons = { board: boardTab, archive: archiveTab };
  boardTab.addEventListener("click", () => open("board"));
  archiveTab.addEventListener("click", () => open("archive"));
  pageEl = h("main", { class: "page" });
  root.replaceChildren(h("header", { class: "tabs" }, boardTab, archiveTab), pageEl);
  open("board");
}

// ---- tabs: leaving a page discards it; opening it again starts it afresh

let current: { name: string; alive: boolean } | null = null;

function open(name: "board" | "archive"): void {
  if (current && current.name === name) return;
  if (current) current.alive = false;
  current = name === "board" ? mountBoard() : mountArchive();
  if (!tabButtons) return;
  for (const [n, b] of Object.entries(tabButtons) as ["board" | "archive", HTMLButtonElement][]) {
    if (n === name) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
}

// ---- board page

function mountBoard(): BoardPage {
  const page: BoardPage = {
    alive: true,
    name: "board",
    cols: {} as Record<Col, ColState>,
    selected: null,
    checklist: null,
    titleDraft: "",
    itemDraft: "",
    addError: "",
    moveError: "",
    archiveError: "",
    renameError: "",
    itemError: "",
    els: {} as BoardEls,
  };

  const newInput = h("input", { testid: "new-card", placeholder: "New card title", autocomplete: "off", "aria-label": "New card title" });
  const addBtn = h("button", { type: "submit", testid: "add-card", text: "add" });
  const addErr = h("p", { class: "error", testid: "add-error", role: "alert" });
  const addForm = h("form", { class: "add-form", on: { submit: (e: Event) => { e.preventDefault(); doAdd(page); } } }, newInput, addBtn);

  const columns = h("div", { class: "columns" });
  for (const c of COLS) {
    const head = h("h2", { testid: `head-${c}` });
    const body = h("div", { class: "col-body" });
    const section = h("section", { class: "col", testid: `col-${c}` }, head, body);
    const wrap = h("div", { class: "column" }, section);
    page.cols[c] = { status: "loading", error: "", cards: [], els: { head, body } };
    if (c === "todo") wrap.append(addForm, addErr);
    columns.append(wrap);
  }

  const detail = h("div", { class: "detail", testid: "detail" });
  const moveErr = h("p", { class: "error", testid: "move-error", role: "alert" });
  const archErr = h("p", { class: "error", testid: "archive-error", role: "alert" });
  page.els = { newInput, addBtn, addErr, detail, moveErr, archErr };

  const root = h("div", { class: "board-page" },
    h("div", { class: "layout" }, columns, h("aside", { class: "side" }, detail)),
    moveErr,
    archErr,
  );
  pageEl.replaceChildren(root);

  for (const c of COLS) loadColumn(page, c);
  renderBoard(page);
  return page;
}

function loadColumn(page: BoardPage, c: Col): void {
  const col = page.cols[c];
  col.status = "loading";
  col.error = "";
  col.cards = [];
  renderBoard(page);
  fetchCards(c).then(list => {
    if (!page.alive) return;
    col.cards = list.map(x => ({ id: x.id, title: x.title, done: x.done, total: x.total, col: c, adding: false }));
    col.status = "ok";
    renderBoard(page);
  }, (e: unknown) => {
    if (!page.alive) return;
    col.status = "error";
    col.error = errText(e);
    renderBoard(page);
  });
}

function renderBoard(page: BoardPage): void {
  for (const c of COLS) renderColumn(page, c);
  page.els.addBtn.disabled = page.cols.todo.status !== "ok";
  page.els.addErr.textContent = page.addError;
  page.els.moveErr.textContent = page.moveError;
  page.els.archErr.textContent = page.archiveError;
  renderDetail(page);
}

function renderColumn(page: BoardPage, c: Col): void {
  const col = page.cols[c];
  const { head, body } = col.els;
  head.textContent = col.status === "ok" ? `${NAME[c]} (${col.cards.length})` : NAME[c];
  body.replaceChildren();
  if (col.status === "loading") {
    body.append(h("p", { class: "muted", text: "loading" }));
  } else if (col.status === "error") {
    body.append(
      h("p", { class: "error", role: "alert", text: `error: ${col.error}` }),
      h("button", { type: "button", testid: `retry-${c}`, text: "retry", on: { click: () => loadColumn(page, c) } }),
    );
  } else {
    const ul = h("ul", { class: "cards" });
    for (const card of col.cards) ul.append(cardRow(page, card));
    body.append(ul);
  }
}

function cardRow(page: BoardPage, card: Card): HTMLElement {
  const cardBtn = h("button", {
    type: "button",
    class: "card" + (page.selected === card ? " selected" : ""),
    testid: "card",
    disabled: card.adding,
    text: card.adding ? `${card.title} (adding…)` : `#${card.id} ${card.title} · ${card.done}/${card.total}`,
    on: { click: () => doSelect(page, card) },
  });
  const moves = h("div", { class: "moves" });
  if (!card.adding) {
    const arr = page.cols[card.col].cards;
    const i = arr.indexOf(card);
    if (card.col !== "todo") moves.append(moveButton(page, card, "left"));
    if (card.col !== "done") moves.append(moveButton(page, card, "right"));
    if (i > 0) moves.append(moveButton(page, card, "up"));
    if (i < arr.length - 1) moves.append(moveButton(page, card, "down"));
  }
  return h("li", { class: "row" }, cardBtn, moves);
}

function moveButton(page: BoardPage, card: Card, dir: Dir): HTMLElement {
  return h("button", {
    type: "button",
    testid: dir,
    text: dir,
    disabled: moveBlocked(page, card, dir),
    on: { click: () => doMove(page, card, dir) },
  });
}

/** whether a move button must be disabled right now */
function moveBlocked(page: BoardPage, card: Card, dir: Dir): boolean {
  const arr = page.cols[card.col].cards;
  const i = arr.indexOf(card);
  if (dir === "up" || dir === "down") {
    const neighbour = arr[i + (dir === "up" ? -1 : 1)];
    return !neighbour || neighbour.adding;
  }
  const to: Col = COLS[COLS.indexOf(card.col) + STEP[dir]];
  const target = page.cols[to];
  if (target.status !== "ok") return true;
  if (target.cards.some(c => c.adding)) return true;
  if (to === "doing" && target.cards.length >= DOING_LIMIT) return true;
  return false;
}

function doMove(page: BoardPage, card: Card, dir: Dir): void {
  const id = card.id;
  if (!page.alive || id === null || card.adding || moveBlocked(page, card, dir)) return;
  const from: Col = card.col;
  const fromArr = page.cols[from].cards;
  const i = fromArr.indexOf(card);
  if (i < 0) return;
  page.moveError = "";

  let to: Col = from;
  let index: number;
  if (dir === "up" || dir === "down") {
    index = dir === "up" ? i - 1 : i + 1;
    fromArr.splice(i, 1);
    fromArr.splice(index, 0, card);
  } else {
    to = COLS[COLS.indexOf(from) + STEP[dir]];
    const toArr = page.cols[to].cards;
    index = toArr.length;
    fromArr.splice(i, 1);
    toArr.push(card);
    card.col = to;
  }
  renderBoard(page);

  moveCard(id, to, index).catch((e: unknown) => {
    if (!page.alive) return;
    const now = page.cols[card.col].cards;
    const k = now.indexOf(card);
    if (k >= 0) now.splice(k, 1);
    const back = page.cols[from].cards;
    back.splice(Math.min(i, back.length), 0, card);
    card.col = from;
    page.moveError = `move error: ${errText(e)}`;
    renderBoard(page);
  });
}

function doAdd(page: BoardPage): void {
  if (!page.alive || page.cols.todo.status !== "ok") return;
  const title = page.els.newInput.value.trim();
  if (!title) return;
  page.addError = "";
  page.els.newInput.value = "";
  const card: Card = { id: null, title, done: 0, total: 0, col: "todo", adding: true };
  page.cols.todo.cards.push(card);
  renderBoard(page);

  addCard("todo", title).then(res => {
    if (!page.alive) return;
    card.id = res.id;
    card.title = res.title;
    card.adding = false;
    renderBoard(page);
  }, (e: unknown) => {
    if (!page.alive) return;
    const arr = page.cols.todo.cards;
    const k = arr.indexOf(card);
    if (k >= 0) arr.splice(k, 1);
    page.addError = `add error: ${errText(e)}`;
    renderBoard(page);
  });
}

function doSelect(page: BoardPage, card: Card): void {
  const id = card.id;
  if (!page.alive || card.adding || id === null) return;
  if (page.selected === card && page.checklist && page.checklist.status !== "error") return;
  page.selected = card;
  page.titleDraft = "";
  page.itemDraft = "";
  page.renameError = "";
  page.itemError = "";
  const cl: Checklist = { card, status: "loading", error: "", items: [] };
  page.checklist = cl;
  renderBoard(page);

  fetchChecklist(id).then(items => {
    if (!page.alive || page.checklist !== cl) return;
    cl.items = items.map(it => ({ id: it.id, text: it.text, done: it.done, pending: false }));
    cl.status = "ok";
    renderBoard(page);
  }, (e: unknown) => {
    if (!page.alive || page.checklist !== cl) return;
    cl.status = "error";
    cl.error = errText(e);
    renderBoard(page);
  });
}

function clearSelection(page: BoardPage): void {
  page.selected = null;
  page.checklist = null;
  page.titleDraft = "";
  page.itemDraft = "";
  page.renameError = "";
  page.itemError = "";
}

function doRename(page: BoardPage, card: Card): void {
  const id = card.id;
  if (!page.alive || id === null) return;
  const title = page.titleDraft.trim();
  if (!title) return;
  const prev = card.title;
  page.renameError = "";
  card.title = title;
  page.titleDraft = "";
  renderBoard(page);

  renameCard(id, title).catch((e: unknown) => {
    if (!page.alive) return;
    if (card.title === title) card.title = prev;
    if (page.selected === card) page.renameError = `rename error: ${errText(e)}`;
    renderBoard(page);
  });
}

function doArchive(page: BoardPage, card: Card): void {
  const id = card.id;
  if (!page.alive || id === null) return;
  const arr = page.cols[card.col].cards;
  const i = arr.indexOf(card);
  if (i < 0) return;
  page.archiveError = "";
  arr.splice(i, 1);
  if (page.selected === card) clearSelection(page);
  renderBoard(page);

  archiveCard(id).catch((e: unknown) => {
    if (!page.alive) return;
    const back = page.cols[card.col].cards;
    back.splice(Math.min(i, back.length), 0, card);
    page.archiveError = `archive error: ${errText(e)}`;
    renderBoard(page);
  });
}

function doToggle(page: BoardPage, cl: Checklist, item: Item): void {
  const cardId = cl.card.id;
  const itemId = item.id;
  if (!page.alive || page.checklist !== cl || cl.status !== "ok" || item.pending) return;
  if (cardId === null || itemId === null) return;
  const want = !item.done;
  const card = cl.card;
  page.itemError = "";
  item.done = want;
  card.done += want ? 1 : -1;
  renderBoard(page);

  toggleItem(cardId, itemId, want).catch((e: unknown) => {
    if (!page.alive) return;
    item.done = !want;
    card.done += want ? -1 : 1;
    if (page.checklist === cl) page.itemError = `item error: ${errText(e)}`;
    renderBoard(page);
  });
}

function doAddItem(page: BoardPage, cl: Checklist): void {
  const cardId = cl.card.id;
  if (!page.alive || page.checklist !== cl || cl.status !== "ok" || cardId === null) return;
  const text = page.itemDraft.trim();
  if (!text) return;
  const card = cl.card;
  page.itemError = "";
  page.itemDraft = "";
  const item: Item = { id: null, text, done: false, pending: true };
  cl.items.push(item);
  card.total += 1;
  renderBoard(page);

  addItem(cardId, text).then(res => {
    if (!page.alive) return;
    item.id = res.id;
    item.text = res.text;
    item.done = res.done;
    item.pending = false;
    renderBoard(page);
  }, (e: unknown) => {
    if (!page.alive) return;
    const k = cl.items.indexOf(item);
    if (k >= 0) cl.items.splice(k, 1);
    card.total -= 1;
    if (page.checklist === cl) page.itemError = `item error: ${errText(e)}`;
    renderBoard(page);
  });
}

function renderDetail(page: BoardPage): void {
  const box = page.els.detail;
  const active = document.activeElement;
  const focusTid = active instanceof HTMLInputElement && box.contains(active) ? active.dataset.testid ?? null : null;
  const card = page.selected;
  const kids: Node[] = [];

  if (!card) {
    kids.push(h("p", { class: "muted", text: "select a card" }));
  } else {
    const cl = page.checklist;
    const ready = !!cl && cl.status === "ok";

    kids.push(
      h("h2", { text: `#${card.id} ${card.title}` }),
      h("p", { class: "muted", text: `in ${NAME[card.col]}` }),
      h("button", { type: "button", class: "danger", testid: "archive", text: "archive", on: { click: () => doArchive(page, card) } }),
    );

    const titleInput = h("input", { testid: "title-input", "aria-label": "New title", autocomplete: "off", value: page.titleDraft });
    titleInput.addEventListener("input", () => { page.titleDraft = titleInput.value; });
    kids.push(h("form", {
      class: "row-form",
      on: { submit: (e: Event) => { e.preventDefault(); doRename(page, card); } },
    }, titleInput, h("button", { type: "submit", testid: "rename", text: "rename" })));
    if (page.renameError) kids.push(h("p", { class: "error", testid: "rename-error", role: "alert", text: page.renameError }));

    const clBox = h("div", { class: "checklist", testid: "checklist" });
    if (!cl || cl.status === "loading") {
      clBox.append(h("p", { class: "muted", text: "loading checklist" }));
    } else if (cl.status === "error") {
      clBox.append(h("p", { class: "error", role: "alert", text: `checklist error: ${cl.error}` }));
    } else {
      const ul = h("ul", { class: "plain" });
      for (const item of cl.items) {
        const label = item.pending
          ? `[ ] ${item.text} (adding…)`
          : `${item.done ? "[x]" : "[ ]"} ${item.text}`;
        ul.append(h("li", { class: "row" },
          h("span", { testid: "item", text: label }),
          item.pending ? null : h("button", { type: "button", testid: "toggle", text: "toggle", on: { click: () => doToggle(page, cl, item) } }),
        ));
      }
      clBox.append(ul);
    }
    kids.push(clBox);

    if (cl && ready) {
      const done = cl.items.filter(i => i.done).length;
      kids.push(h("p", { testid: "progress", text: `${done}/${cl.items.length} done` }));
    }

    const itemInput = h("input", { testid: "item-input", placeholder: "New checklist item", autocomplete: "off", "aria-label": "New checklist item", value: page.itemDraft });
    itemInput.addEventListener("input", () => { page.itemDraft = itemInput.value; });
    kids.push(h("form", {
      class: "row-form",
      on: { submit: (e: Event) => { e.preventDefault(); if (cl) doAddItem(page, cl); } },
    }, itemInput, h("button", { type: "submit", testid: "add-item", text: "add", disabled: !ready })));
    if (page.itemError) kids.push(h("p", { class: "error", testid: "item-error", role: "alert", text: page.itemError }));
  }

  box.replaceChildren(...kids);
  if (focusTid) {
    const el = box.querySelector(`input[data-testid="${focusTid}"]`);
    if (el instanceof HTMLElement) el.focus();
  }
}

// ---- archive page

function mountArchive(): ArchivePage {
  const list = h("div", { testid: "archived", class: "archived" });
  const restoreErr = h("p", { class: "error", testid: "restore-error", role: "alert" });
  const page: ArchivePage = {
    alive: true,
    name: "archive",
    status: "loading",
    error: "",
    rows: [],
    restoreError: "",
    els: { list, restoreErr },
  };
  pageEl.replaceChildren(h("section", { class: "archive-page" }, h("h2", { text: "Archive" }), list, restoreErr));
  renderArchive(page);

  fetchArchived().then(archived => {
    if (!page.alive) return;
    page.rows = archived.map(x => ({ id: x.id, title: x.title }));
    page.status = "ok";
    renderArchive(page);
  }, (e: unknown) => {
    if (!page.alive) return;
    page.status = "error";
    page.error = errText(e);
    renderArchive(page);
  });
  return page;
}

function renderArchive(page: ArchivePage): void {
  const { list, restoreErr } = page.els;
  list.replaceChildren();
  if (page.status === "loading") {
    list.append(h("p", { class: "muted", text: "loading archive" }));
  } else if (page.status === "error") {
    list.append(h("p", { class: "error", role: "alert", text: `archive error: ${page.error}` }));
  } else {
    const ul = h("ul", { class: "plain" });
    for (const row of page.rows) {
      ul.append(h("li", { class: "row" },
        h("span", { testid: "archived-card", text: `#${row.id} ${row.title}` }),
        h("button", { type: "button", testid: "restore", text: "restore", on: { click: () => doRestore(page, row) } }),
      ));
    }
    list.append(ul);
  }
  restoreErr.textContent = page.restoreError;
}

function doRestore(page: ArchivePage, row: ArchivedRow): void {
  if (!page.alive) return;
  const i = page.rows.indexOf(row);
  if (i < 0) return;
  page.restoreError = "";
  page.rows.splice(i, 1);
  renderArchive(page);

  restoreCard(row.id).catch((e: unknown) => {
    if (!page.alive) return;
    page.rows.splice(Math.min(i, page.rows.length), 0, row);
    page.restoreError = `restore error: ${errText(e)}`;
    renderArchive(page);
  });
}
