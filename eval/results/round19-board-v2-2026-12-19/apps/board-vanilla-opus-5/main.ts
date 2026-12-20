import * as api from "./api.js";
import type { Column, Card, Item, Archived } from "./api.js";

const COLUMNS: Column[] = ["todo", "doing", "done"];
const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

// ---------- tiny DOM helper ----------

type Attrs = Record<string, string | boolean | ((e: Event) => void) | undefined>;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, ""), v);
    else if (v === true) el.setAttribute(k, "");
    else if (k === "testid") el.setAttribute("data-testid", v);
    else el.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- app shell ----------

type Page = { el: HTMLElement; dispose(): void };

const CSS = `
.sb-app{font:14px/1.4 system-ui,sans-serif;color:#1d1d1f;max-width:1100px;margin:0 auto;padding:16px}
.sb-app .tabs{display:flex;gap:8px;margin-bottom:16px}
.sb-app .tabs button[aria-selected="true"]{font-weight:600;border-bottom:2px solid currentColor}
.sb-app .board-page{display:grid;grid-template-columns:1fr 300px;gap:16px}
.sb-app .board-page>.errors{grid-column:1/-1}
.sb-app .board{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.sb-app .column{background:#f4f4f6;border-radius:8px;padding:8px}
.sb-app .card-list,.sb-app .items{list-style:none;margin:0;padding:0}
.sb-app .card-row{display:flex;flex-wrap:wrap;align-items:center;gap:4px;background:#fff;border-radius:6px;padding:6px;margin-bottom:6px}
.sb-app .card-row .card{flex:1 1 100%;cursor:pointer}
.sb-app .card-row.adding{opacity:.6}
.sb-app .card-row.selected{outline:2px solid #3b6fd8}
.sb-app .error{color:#b00020}
.sb-app .detail{border-left:1px solid #ddd;padding-left:12px}
@media (max-width:760px){.sb-app .board-page,.sb-app .board{grid-template-columns:1fr}.sb-app .detail{border:0;padding:0}}
`;

export default function mount(root: HTMLElement) {
  root.classList.add("sb-app");
  if (!document.getElementById("sb-style")) document.head.append(h("style", { id: "sb-style" }, CSS));
  let current: "board" | "archive" = "board";
  let page: Page | null = null;

  const tabBoard = h("button", { type: "button", testid: "tab-board", onclick: () => open("board") }, "Board");
  const tabArchive = h("button", { type: "button", testid: "tab-archive", onclick: () => open("archive") }, "Archive");
  const nav = h("nav", { class: "tabs", role: "tablist" }, tabBoard, tabArchive);
  const main = h("main");
  root.replaceChildren(nav, main);

  function open(which: "board" | "archive", force = false) {
    if (!force && which === current && page) return;
    page?.dispose();
    current = which;
    tabBoard.setAttribute("aria-selected", String(which === "board"));
    tabArchive.setAttribute("aria-selected", String(which === "archive"));
    page = which === "board" ? boardPage() : archivePage();
    main.replaceChildren(page.el);
  }
  open("board", true);
}

// ---------- board page ----------

type BCard = { key: string; id: number | null; title: string; done: number; total: number; adding: boolean };
type ColState = { status: "loading" | "error" | "ok"; error: string; cards: BCard[]; token: number };
type BItem = { key: string; id: number | null; text: string; done: boolean; adding: boolean };
type ChecklistState = { cardId: number; status: "loading" | "error" | "ok"; error: string; items: BItem[]; token: number };

type OpBody =
  | { kind: "move"; id: number; column: Column; index: number }
  | { kind: "add"; tempKey: string; title: string; result?: { id: number; title: string } }
  | { kind: "rename"; id: number; title: string; result?: { title: string } }
  | { kind: "archive"; id: number }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean }
  | { kind: "addItem"; cardId: number; tempKey: string; text: string; result?: Item };
type Op = OpBody & { seq: number; accepted: boolean };

type View = { cols: Record<Column, BCard[]>; checklist: BItem[] | null; checklistCard: number | null };

const toBCard = (c: Card): BCard => ({ key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total, adding: false });
const toBItem = (i: Item): BItem => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done, adding: false });

function findCard(view: View, id: number): { column: Column; index: number } | null {
  for (const column of COLUMNS) {
    const index = view.cols[column].findIndex(c => c.id === id);
    if (index >= 0) return { column, index };
  }
  return null;
}

/** applies one write to a view (the shown board, or the server's last known board when folding) */
function applyOp(op: OpBody, view: View) {
  switch (op.kind) {
    case "move": {
      const at = findCard(view, op.id);
      if (!at) return;
      const [card] = view.cols[at.column].splice(at.index, 1);
      const target = view.cols[op.column];
      target.splice(Math.max(0, Math.min(op.index, target.length)), 0, card);
      return;
    }
    case "add": {
      const r = op.result;
      view.cols.todo.push({ key: op.tempKey, id: r ? r.id : null, title: r ? r.title : op.title, done: 0, total: 0, adding: !r });
      return;
    }
    case "rename": {
      const at = findCard(view, op.id);
      if (at) view.cols[at.column][at.index].title = op.result ? op.result.title : op.title;
      return;
    }
    case "archive": {
      const at = findCard(view, op.id);
      if (at) view.cols[at.column].splice(at.index, 1);
      return;
    }
    case "toggle": {
      let changed = true;
      if (view.checklist && view.checklistCard === op.cardId) {
        const item = view.checklist.find(i => i.id === op.itemId);
        if (item) { changed = item.done !== op.done; item.done = op.done; }
      }
      const at = findCard(view, op.cardId);
      if (at && changed) {
        const c = view.cols[at.column][at.index];
        c.done = Math.max(0, Math.min(c.total, c.done + (op.done ? 1 : -1)));
      }
      return;
    }
    case "addItem": {
      const r = op.result;
      const done = r ? r.done : false;
      if (view.checklist && view.checklistCard === op.cardId) {
        view.checklist.push({ key: op.tempKey, id: r ? r.id : null, text: r ? r.text : op.text, done, adding: !r });
      }
      const at = findCard(view, op.cardId);
      if (at) {
        const c = view.cols[at.column][at.index];
        c.total += 1;
        if (done) c.done += 1;
      }
      return;
    }
  }
}

function boardPage(): Page {
  let alive = true;
  let seq = 0;
  let tempSeq = 0;
  let checklistToken = 0;

  const cols: Record<Column, ColState> = {
    todo: { status: "loading", error: "", cards: [], token: 0 },
    doing: { status: "loading", error: "", cards: [], token: 0 },
    done: { status: "loading", error: "", cards: [], token: 0 },
  };
  let ops: Op[] = [];
  let selectedId: number | null = null;
  let checklist: ChecklistState | null = null;
  let moveError = "", addError = "", archiveError = "", renameError = "", itemError = "";

  // ----- loading -----

  function loadColumn(column: Column) {
    const col = cols[column];
    const token = ++col.token;
    col.status = "loading"; col.error = ""; col.cards = [];
    api.fetchCards(column).then(
      cards => {
        if (!alive || col.token !== token) return;
        col.status = "ok"; col.cards = cards.map(toBCard);
        render();
      },
      e => {
        if (!alive || col.token !== token) return;
        col.status = "error"; col.error = message(e);
        render();
      },
    );
  }

  function loadChecklist(cardId: number) {
    const token = ++checklistToken;
    checklist = { cardId, status: "loading", error: "", items: [], token };
    const state = checklist;
    api.fetchChecklist(cardId).then(
      items => {
        if (!alive || checklist !== state || state.token !== token) return;
        state.status = "ok"; state.items = items.map(toBItem);
        render();
      },
      e => {
        if (!alive || checklist !== state || state.token !== token) return;
        state.status = "error"; state.error = message(e);
        render();
      },
    );
  }

  // ----- writes -----

  function baseView(): View {
    const ok = checklist && checklist.status === "ok";
    return {
      cols: { todo: cols.todo.cards, doing: cols.doing.cards, done: cols.done.cards },
      checklist: ok ? checklist!.items : null,
      checklistCard: ok ? checklist!.cardId : null,
    };
  }

  function view(): View {
    const ok = checklist && checklist.status === "ok";
    const v: View = {
      cols: {
        todo: cols.todo.cards.map(c => ({ ...c })),
        doing: cols.doing.cards.map(c => ({ ...c })),
        done: cols.done.cards.map(c => ({ ...c })),
      },
      checklist: ok ? checklist!.items.map(i => ({ ...i })) : null,
      checklistCard: ok ? checklist!.cardId : null,
    };
    for (const op of ops) applyOp(op, v);
    return v;
  }

  /** fold the answered writes at the front of the queue into the known server state */
  function fold() {
    while (ops.length && ops[0].accepted) {
      const op = ops.shift()!;
      applyOp(op, baseView());
    }
  }

  function start<T>(body: OpBody, call: () => Promise<T>, onOk: (op: Op, r: T) => void, onFail: (msg: string) => void) {
    const op: Op = { ...body, seq: ++seq, accepted: false } as Op;
    ops.push(op);
    render();
    let p: Promise<T>;
    try { p = call(); } catch (e) { p = Promise.reject(e); }
    p.then(
      r => {
        if (!alive) return;
        onOk(op, r);
        op.accepted = true;
        fold();
        render();
      },
      e => {
        if (!alive) return;
        ops = ops.filter(o => o !== op);
        onFail(message(e));
        render();
      },
    );
  }

  function move(id: number, dir: "left" | "right" | "up" | "down") {
    const v = view();
    const at = findCard(v, id);
    if (!at) return;
    let column = at.column, index = at.index;
    const ci = COLUMNS.indexOf(at.column);
    if (dir === "left" || dir === "right") {
      const next = COLUMNS[ci + (dir === "left" ? -1 : 1)];
      if (!next || cols[next].status !== "ok") return;
      if (next === "doing" && v.cols.doing.length >= WIP_LIMIT) return;
      column = next; index = v.cols[next].length;
    } else {
      index = at.index + (dir === "up" ? -1 : 1);
      if (index < 0 || index >= v.cols[column].length) return;
    }
    moveError = "";
    start({ kind: "move", id, column, index }, () => api.moveCard(id, column, index), () => {}, msg => { moveError = msg; });
  }

  function addCard() {
    const title = newCard.value.trim();
    if (!title || cols.todo.status !== "ok") return;
    newCard.value = "";
    addError = "";
    const tempKey = `t${++tempSeq}`;
    start({ kind: "add", tempKey, title }, () => api.addCard("todo", title),
      (op, r) => { if (op.kind === "add") op.result = { id: r.id, title: r.title ?? title }; },
      msg => { addError = msg; });
  }

  function select(id: number) {
    if (selectedId === id) return;
    selectedId = id;
    renameError = ""; itemError = "";
    titleInput.value = ""; itemInput.value = "";
    loadChecklist(id);
    render();
  }

  function deselect() {
    selectedId = null;
    checklist = null;
    checklistToken++;
    renameError = ""; itemError = "";
    titleInput.value = ""; itemInput.value = "";
  }

  function rename() {
    const id = selectedId;
    const title = titleInput.value.trim();
    if (id === null || !title) return;
    renameError = "";
    start({ kind: "rename", id, title }, () => api.renameCard(id, title),
      (op, r) => { if (op.kind === "rename") op.result = { title: r.title ?? title }; },
      msg => { if (selectedId === id) renameError = msg; });
  }

  function archive() {
    const id = selectedId;
    if (id === null) return;
    deselect();
    archiveError = "";
    start({ kind: "archive", id }, () => api.archiveCard(id), () => {}, msg => { archiveError = msg; });
  }

  function toggle(itemId: number, done: boolean) {
    const cardId = selectedId;
    if (cardId === null) return;
    itemError = "";
    start({ kind: "toggle", cardId, itemId, done }, () => api.toggleItem(cardId, itemId, done), () => {},
      msg => { if (selectedId === cardId) itemError = msg; });
  }

  function addItem() {
    const cardId = selectedId;
    const text = itemInput.value.trim();
    if (cardId === null || !text) return;
    itemInput.value = "";
    itemError = "";
    const tempKey = `n${++tempSeq}`;
    start({ kind: "addItem", cardId, tempKey, text }, () => api.addItem(cardId, text),
      (op, r) => { if (op.kind === "addItem") op.result = { id: r.id, text: r.text ?? text, done: !!r.done }; },
      msg => { if (selectedId === cardId) itemError = msg; });
  }

  // ----- static elements -----

  const colEls = {} as Record<Column, { head: HTMLElement; body: HTMLElement }>;
  const board = h("div", { class: "board" });
  const newCard = h("input", { type: "text", testid: "new-card", placeholder: "New card title", "aria-label": "New card title" });
  newCard.addEventListener("keydown", e => { if ((e as KeyboardEvent).key === "Enter") addCard(); });
  const addRow = h("div", { class: "add-card" }, newCard, h("button", { type: "button", testid: "add-card", onclick: addCard }, "Add"));
  const addErrorSlot = h("div");
  for (const column of COLUMNS) {
    const head = h("h2", { testid: `head-${column}` });
    const body = h("div", { class: "cards" });
    const section = h("section", { class: "column", testid: `col-${column}` }, head, body);
    if (column === "todo") section.append(addRow, addErrorSlot);
    colEls[column] = { head, body };
    board.append(section);
  }
  const boardErrors = h("div", { class: "errors" });

  const titleInput = h("input", { type: "text", testid: "title-input", placeholder: "New title", "aria-label": "New title" });
  titleInput.addEventListener("keydown", e => { if ((e as KeyboardEvent).key === "Enter") rename(); });
  const itemInput = h("input", { type: "text", testid: "item-input", placeholder: "New item", "aria-label": "New item" });
  itemInput.addEventListener("keydown", e => { if ((e as KeyboardEvent).key === "Enter") addItem(); });
  const detailTitle = h("h3");
  const detailColumn = h("p");
  const renameErrorSlot = h("div");
  const checklistEl = h("div", { testid: "checklist" });
  const itemErrorSlot = h("div");
  const selectedPane = h("div", { class: "selected" },
    detailTitle, detailColumn,
    h("div", { class: "rename" }, titleInput, h("button", { type: "button", testid: "rename", onclick: rename }, "Rename")),
    renameErrorSlot,
    h("button", { type: "button", testid: "archive", onclick: archive }, "Archive"),
    checklistEl,
    h("div", { class: "add-item" }, itemInput, h("button", { type: "button", testid: "add-item", onclick: addItem }, "Add item")),
    itemErrorSlot,
  );
  const emptyPane = h("p", {}, "select a card");
  const detail = h("aside", { testid: "detail", class: "detail" });

  const el = h("div", { class: "board-page" }, boardErrors, board, detail);

  // ----- render -----

  function errorEl(testid: string, text: string) {
    return text ? h("p", { class: "error", testid, role: "alert" }, text) : null;
  }

  function render() {
    if (!alive) return;
    const v = view();
    const doingFull = cols.doing.status !== "ok" || v.cols.doing.length >= WIP_LIMIT;

    boardErrors.replaceChildren(...[errorEl("move-error", moveError && `move error: ${moveError}`), errorEl("archive-error", archiveError && `archive error: ${archiveError}`)].filter((x): x is HTMLParagraphElement => !!x));
    addErrorSlot.replaceChildren(...[errorEl("add-error", addError && `add error: ${addError}`)].filter((x): x is HTMLParagraphElement => !!x));

    COLUMNS.forEach((column, ci) => {
      const col = cols[column];
      const { head, body } = colEls[column];
      const cards = v.cols[column];
      head.textContent = col.status === "ok" ? `${NAMES[column]} (${cards.length})` : NAMES[column];
      if (col.status === "loading") { body.replaceChildren(h("p", { class: "status" }, "loading")); return; }
      if (col.status === "error") {
        body.replaceChildren(h("p", { class: "error" }, `error: ${col.error}`),
          h("button", { type: "button", testid: `retry-${column}`, onclick: () => { loadColumn(column); render(); } }, "Retry"));
        return;
      }
      const list = h("ul", { class: "card-list" });
      cards.forEach((c, i) => {
        if (c.adding || c.id === null) {
          list.append(h("li", { class: "card-row adding" }, h("div", { testid: "card", class: "card" }, `${c.title} (adding…)`)));
          return;
        }
        const id = c.id;
        const prev = COLUMNS[ci - 1], next = COLUMNS[ci + 1];
        const btn = (dir: "left" | "right" | "up" | "down", label: string, disabled: boolean) =>
          h("button", { type: "button", testid: dir, "aria-label": `move ${dir}`, disabled, onclick: () => move(id, dir) }, label);
        const row = h("li", { class: "card-row" + (selectedId === id ? " selected" : "") },
          h("div", { testid: "card", class: "card", role: "button", tabindex: "0", onclick: () => select(id) }, `#${id} ${c.title} · ${c.done}/${c.total}`),
          prev ? btn("left", "←", cols[prev].status !== "ok" || (prev === "doing" && doingFull)) : null,
          next ? btn("right", "→", cols[next].status !== "ok" || (next === "doing" && doingFull)) : null,
          i > 0 ? btn("up", "↑", false) : null,
          i < cards.length - 1 ? btn("down", "↓", false) : null,
        );
        list.append(row);
      });
      body.replaceChildren(list);
    });

    // detail
    const at = selectedId !== null ? findCard(v, selectedId) : null;
    if (selectedId === null || !at) {
      if (detail.firstChild !== emptyPane || detail.childNodes.length !== 1) detail.replaceChildren(emptyPane);
      return;
    }
    if (detail.firstChild !== selectedPane) detail.replaceChildren(selectedPane);
    const card = v.cols[at.column][at.index];
    detailTitle.textContent = `#${card.id} ${card.title}`;
    detailColumn.textContent = `in ${NAMES[at.column]}`;
    renameErrorSlot.replaceChildren(...[errorEl("rename-error", renameError && `rename error: ${renameError}`)].filter((x): x is HTMLParagraphElement => !!x));
    itemErrorSlot.replaceChildren(...[errorEl("item-error", itemError && `item error: ${itemError}`)].filter((x): x is HTMLParagraphElement => !!x));

    if (!checklist || checklist.status === "loading") { checklistEl.replaceChildren(h("p", {}, "loading checklist")); return; }
    if (checklist.status === "error") {
      const cardId = checklist.cardId;
      checklistEl.replaceChildren(h("p", { class: "error" }, `checklist error: ${checklist.error}`),
        h("button", { type: "button", testid: "retry-checklist", onclick: () => { loadChecklist(cardId); render(); } }, "Retry"));
      return;
    }
    const items = v.checklist ?? [];
    const ul = h("ul", { class: "items" });
    for (const it of items) {
      const text = `[${it.done ? "x" : " "}] ${it.text}${it.adding ? " (adding…)" : ""}`;
      const itemId = it.id;
      ul.append(h("li", {}, h("span", { testid: "item" }, text),
        it.adding || itemId === null ? null : h("button", { type: "button", testid: "toggle", "aria-label": `toggle ${it.text}`, onclick: () => toggle(itemId, !it.done) }, "Toggle")));
    }
    const doneCount = items.filter(i => i.done).length;
    checklistEl.replaceChildren(ul, h("p", { testid: "progress" }, `${doneCount}/${items.length} done`));
  }

  for (const column of COLUMNS) loadColumn(column);
  render();

  return { el, dispose() { alive = false; } };
}

// ---------- archive page ----------

function archivePage(): Page {
  let alive = true;
  let token = 0;
  let status: "loading" | "error" | "ok" = "loading";
  let loadError = "";
  let items: Archived[] = [];
  let restoring = new Set<number>();
  let restoreError = "";

  const list = h("div", { testid: "archived" });
  const errSlot = h("div");
  const el = h("div", { class: "archive-page" }, h("h2", {}, "Archive"), errSlot, list);

  function load() {
    const t = ++token;
    status = "loading"; loadError = ""; items = [];
    api.fetchArchived().then(
      r => { if (!alive || t !== token) return; status = "ok"; items = r; render(); },
      e => { if (!alive || t !== token) return; status = "error"; loadError = message(e); render(); },
    );
  }

  function restore(id: number) {
    if (restoring.has(id)) return;
    restoreError = "";
    restoring.add(id);
    render();
    let p: Promise<unknown>;
    try { p = api.restoreCard(id); } catch (e) { p = Promise.reject(e); }
    p.then(
      () => { if (!alive) return; restoring.delete(id); items = items.filter(a => a.id !== id); render(); },
      e => { if (!alive) return; restoring.delete(id); restoreError = message(e); render(); },
    );
  }

  function render() {
    if (!alive) return;
    errSlot.replaceChildren(...(restoreError ? [h("p", { class: "error", testid: "restore-error", role: "alert" }, `restore error: ${restoreError}`)] : []));
    if (status === "loading") { list.replaceChildren(h("p", {}, "loading archive")); return; }
    if (status === "error") {
      list.replaceChildren(h("p", { class: "error" }, `archive error: ${loadError}`),
        h("button", { type: "button", testid: "retry-archive", onclick: () => { load(); render(); } }, "Retry"));
      return;
    }
    const ul = h("ul");
    for (const a of items) {
      if (restoring.has(a.id)) continue;
      ul.append(h("li", {}, h("span", { testid: "archived-card" }, `#${a.id} ${a.title}`),
        h("button", { type: "button", testid: "restore", onclick: () => restore(a.id) }, "Restore")));
    }
    list.replaceChildren(ul);
  }

  load();
  render();
  return { el, dispose() { alive = false; } };
}
