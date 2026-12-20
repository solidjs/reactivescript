import * as api from "./api.js";
import type { Archived, Card, Column, Item } from "./api.js";

// ---------------------------------------------------------------------------
// Small DOM helper

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, unknown>;

function h(tag: string, attrs: Attrs = {}, ...children: (Child | Child[])[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "testid") el.setAttribute("data-testid", String(v));
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") el.className = String(v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return el;
}

function message(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

function input(testid: string, placeholder: string, onEnter: () => void): HTMLInputElement {
  const el = document.createElement("input");
  el.type = "text";
  el.setAttribute("data-testid", testid);
  el.placeholder = placeholder;
  el.setAttribute("aria-label", placeholder);
  el.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); onEnter(); } });
  return el;
}

/** Re-render while keeping focus on a persistent input that is moved into the new tree. */
function swap(root: HTMLElement, next: Node) {
  const active = document.activeElement as HTMLInputElement | null;
  const sel = active && active.tagName === "INPUT" ? [active.selectionStart, active.selectionEnd] as const : null;
  root.replaceChildren(next);
  if (active && active !== document.activeElement && active.isConnected) {
    active.focus();
    if (sel && sel[0] !== null && sel[1] !== null) { try { active.setSelectionRange(sel[0], sel[1]); } catch { /* ignore */ } }
  }
}

interface Page { el: HTMLElement; destroy(): void }

// ---------------------------------------------------------------------------
// Board page

const COLS: Column[] = ["todo", "doing", "done"];
const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;
const isColumn = (c: unknown): c is Column => c === "todo" || c === "doing" || c === "done";

type ColState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; cards: Card[] };

/** A card as shown: a real card, or one still being added (no id yet). */
type ViewCard = { key: string; id: number | null; title: string; done: number; total: number };
type ViewItem = { key: string; id: number | null; text: string; done: boolean };

type OpBody =
  | { kind: "move"; id: number; column: Column; index: number }
  | { kind: "add"; temp: number; title: string; id?: number }
  | { kind: "rename"; id: number; title: string }
  | { kind: "archive"; id: number }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean; from: boolean }
  | { kind: "addItem"; cardId: number; temp: number; text: string; item?: Item };
/** A write shown on screen before the server answered it. Accepted writes are folded into the
 *  confirmed state in the order they were made; declined ones are dropped, which undoes exactly them. */
type Op = OpBody & { accepted: boolean };

type CheckState = {
  cardId: number;
  token: number;
  status: "loading" | "error" | "ok";
  message: string;
  items: Item[];
};

type Cols = Partial<Record<Column, ViewCard[]>>;

const toView = (c: Card): ViewCard => ({ key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total });

function findCard(cols: Cols, id: number): { col: Column; index: number; card: ViewCard } | null {
  for (const col of COLS) {
    const list = cols[col];
    if (!list) continue;
    const index = list.findIndex(c => c.id === id);
    if (index >= 0) return { col, index, card: list[index] };
  }
  return null;
}

function applyToCards(cols: Cols, op: Op) {
  switch (op.kind) {
    case "move": {
      const found = findCard(cols, op.id);
      if (!found) return;
      cols[found.col]!.splice(found.index, 1);
      const target = cols[op.column];
      if (target) target.splice(Math.max(0, Math.min(op.index, target.length)), 0, found.card);
      return;
    }
    case "add": {
      const todo = cols.todo;
      if (!todo) return;
      if (op.id === undefined) todo.push({ key: `t${op.temp}`, id: null, title: op.title, done: 0, total: 0 });
      else if (!findCard(cols, op.id)) todo.push({ key: `c${op.id}`, id: op.id, title: op.title, done: 0, total: 0 });
      return;
    }
    case "rename": {
      const found = findCard(cols, op.id);
      if (found) found.card.title = op.title;
      return;
    }
    case "archive": {
      const found = findCard(cols, op.id);
      if (found) cols[found.col]!.splice(found.index, 1);
      return;
    }
    case "toggle": {
      const found = findCard(cols, op.cardId);
      if (found) found.card.done = Math.max(0, Math.min(found.card.total, found.card.done + Number(op.done) - Number(op.from)));
      return;
    }
    case "addItem": {
      const found = findCard(cols, op.cardId);
      if (found) found.card.total += 1;
      return;
    }
  }
}

function applyToItems(items: ViewItem[], op: Op) {
  if (op.kind === "toggle") {
    const it = items.find(i => i.id === op.itemId);
    if (it) it.done = op.done;
  } else if (op.kind === "addItem") {
    if (op.item === undefined) items.push({ key: `t${op.temp}`, id: null, text: op.text, done: false });
    else if (!items.some(i => i.id === op.item!.id)) items.push({ key: `i${op.item.id}`, id: op.item.id, text: op.item.text, done: op.item.done });
  }
}

function boardPage(): Page {
  let alive = true;
  let tempSeq = 0;
  const cols: Record<Column, ColState> = { todo: { status: "loading" }, doing: { status: "loading" }, done: { status: "loading" } };
  const colToken: Record<Column, number> = { todo: 0, doing: 0, done: 0 };
  let ops: Op[] = [];
  let selected: number | null = null;
  let check: CheckState | null = null;
  let checkToken = 0;
  let moveError: string | null = null;
  let addError: string | null = null;
  let archiveError: string | null = null;
  let renameError: { cardId: number; message: string } | null = null;
  let itemError: { cardId: number; message: string } | null = null;

  const newCard = input("new-card", "New card title", () => addCard());
  const titleInput = input("title-input", "New title", () => rename());
  const itemInput = input("item-input", "New checklist item", () => addItem());

  const el = h("div", { class: "board-page" });

  // ----- state helpers

  function viewCols(): Cols {
    const out: Cols = {};
    for (const c of COLS) { const s = cols[c]; if (s.status === "ok") out[c] = s.cards.map(toView); }
    for (const op of ops) applyToCards(out, op);
    return out;
  }

  function viewItems(): ViewItem[] | null {
    if (!check || check.status !== "ok") return null;
    const items: ViewItem[] = check.items.map(i => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done }));
    for (const op of ops) if ((op.kind === "toggle" || op.kind === "addItem") && op.cardId === check.cardId) applyToItems(items, op);
    return items;
  }

  /** Fold accepted writes, in the order they were made, into the confirmed state. */
  function fold() {
    while (ops.length && ops[0].accepted) {
      const op = ops.shift()!;
      // Confirmed cards are stored as plain Card objects; apply on a view copy and write back.
      const view: Cols = {};
      for (const c of COLS) { const s = cols[c]; if (s.status === "ok") view[c] = s.cards.map(toView); }
      applyToCards(view, op);
      for (const c of COLS) {
        const s = cols[c];
        const v = view[c];
        if (s.status === "ok" && v) s.cards = v.filter(x => x.id !== null).map(x => ({ id: x.id!, title: x.title, done: x.done, total: x.total }));
      }
      if (check && check.status === "ok" && (op.kind === "toggle" || op.kind === "addItem") && op.cardId === check.cardId) {
        const items: ViewItem[] = check.items.map(i => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done }));
        applyToItems(items, op);
        check.items = items.filter(i => i.id !== null).map(i => ({ id: i.id!, text: i.text, done: i.done }));
      }
    }
  }

  function start<T>(body: OpBody, call: () => Promise<T>, onOk: (op: Op, r: T) => void, onFail: (msg: string) => void) {
    const op = { ...body, accepted: false } as Op;
    ops.push(op);
    render();
    let p: Promise<T>;
    try { p = call(); } catch (e) { p = Promise.reject(e); }
    p.then(
      r => {
        if (!alive) return;
        try { onOk(op, r); } catch { /* keep what was shown */ }
        op.accepted = true;
        fold();
        render();
      },
      e => {
        if (!alive) return;
        if (op.kind === "toggle") {
          // A later toggle of the same item now starts from where this one started.
          const at = ops.indexOf(op);
          const next = ops.slice(at + 1).find(o => o.kind === "toggle" && o.cardId === op.cardId && o.itemId === op.itemId);
          if (next && next.kind === "toggle") next.from = op.from;
        }
        ops = ops.filter(o => o !== op);
        onFail(message(e));
        render();
      },
    );
  }

  // ----- loading

  function loadColumn(col: Column) {
    const token = ++colToken[col];
    cols[col] = { status: "loading" };
    render();
    let p: Promise<Card[]>;
    try { p = api.fetchCards(col); } catch (e) { p = Promise.reject(e); }
    p.then(
      cards => {
        if (!alive || token !== colToken[col]) return;
        cols[col] = { status: "ok", cards: Array.isArray(cards) ? cards : [] };
        render();
      },
      e => {
        if (!alive || token !== colToken[col]) return;
        cols[col] = { status: "error", message: message(e) };
        render();
      },
    );
  }

  function loadChecklist(cardId: number) {
    const token = ++checkToken;
    check = { cardId, token, status: "loading", message: "", items: [] };
    render();
    let p: Promise<Item[]>;
    try { p = api.fetchChecklist(cardId); } catch (e) { p = Promise.reject(e); }
    p.then(
      items => {
        if (!alive || !check || check.token !== token) return;
        check.status = "ok";
        check.items = Array.isArray(items) ? items : [];
        render();
      },
      e => {
        if (!alive || !check || check.token !== token) return;
        check.status = "error";
        check.message = message(e);
        render();
      },
    );
  }

  // ----- actions

  function select(id: number) {
    if (selected === id) return;
    selected = id;
    titleInput.value = "";
    itemInput.value = "";
    renameError = null;
    itemError = null;
    loadChecklist(id);
  }

  function deselect() {
    selected = null;
    check = null;
    checkToken++;
    titleInput.value = "";
    itemInput.value = "";
    renameError = null;
    itemError = null;
  }

  function move(id: number, dir: "left" | "right" | "up" | "down") {
    const view = viewCols();
    const found = findCard(view, id);
    if (!found) return;
    const list = view[found.col]!;
    let column: Column = found.col;
    let index: number;
    if (dir === "up" || dir === "down") {
      index = found.index + (dir === "up" ? -1 : 1);
      const other = list[index];
      if (!other || other.id === null) return;
    } else {
      const ci = COLS.indexOf(found.col) + (dir === "left" ? -1 : 1);
      if (ci < 0 || ci >= COLS.length) return;
      column = COLS[ci];
      const target = view[column];
      if (!target) return;
      if (column === "doing" && target.length >= WIP_LIMIT) return;
      index = target.filter(c => c.id !== null).length;
    }
    moveError = null;
    start(
      { kind: "move", id, column, index },
      () => api.moveCard(id, column, index),
      (op, r) => {
        if (op.kind !== "move" || !r) return;
        if (isColumn(r.column)) op.column = r.column;
        if (typeof r.index === "number" && Number.isFinite(r.index)) op.index = r.index;
      },
      msg => { moveError = msg; },
    );
  }

  function addCard() {
    const title = newCard.value.trim();
    if (!title) return;
    newCard.value = "";
    addError = null;
    start(
      { kind: "add", temp: ++tempSeq, title },
      () => api.addCard("todo", title),
      (op, r) => {
        if (op.kind !== "add") return;
        op.id = r.id;
        if (typeof r.title === "string" && r.title) op.title = r.title;
      },
      msg => { addError = msg; },
    );
  }

  function rename() {
    const id = selected;
    if (id === null) return;
    const title = titleInput.value.trim();
    if (!title) return;
    renameError = null;
    start(
      { kind: "rename", id, title },
      () => api.renameCard(id, title),
      (op, r) => { if (op.kind === "rename" && r && typeof r.title === "string" && r.title) op.title = r.title; },
      msg => { renameError = { cardId: id, message: msg }; },
    );
  }

  function archive() {
    const id = selected;
    if (id === null) return;
    archiveError = null;
    deselect();
    start({ kind: "archive", id }, () => api.archiveCard(id), () => {}, msg => { archiveError = msg; });
  }

  function toggle(item: ViewItem) {
    const cardId = selected;
    if (cardId === null || item.id === null) return;
    const itemId = item.id;
    const done = !item.done;
    itemError = null;
    start(
      { kind: "toggle", cardId, itemId, done, from: item.done },
      () => api.toggleItem(cardId, itemId, done),
      () => {},
      msg => { itemError = { cardId, message: msg }; },
    );
  }

  function addItem() {
    const cardId = selected;
    if (cardId === null) return;
    const text = itemInput.value.trim();
    if (!text) return;
    itemInput.value = "";
    itemError = null;
    start(
      { kind: "addItem", cardId, temp: ++tempSeq, text },
      () => api.addItem(cardId, text),
      (op, r) => {
        if (op.kind !== "addItem") return;
        op.item = { id: r.id, text: typeof r.text === "string" ? r.text : text, done: !!r.done };
      },
      msg => { itemError = { cardId, message: msg }; },
    );
  }

  // ----- rendering

  function renderColumn(col: Column, view: Cols): HTMLElement {
    const state = cols[col];
    const cards = view[col];
    const heading = h("h2", { testid: `head-${col}` }, cards ? `${NAMES[col]} (${cards.length})` : NAMES[col]);
    let body: HTMLElement;
    if (state.status === "loading") body = h("p", { class: "muted", role: "status" }, "loading");
    else if (state.status === "error")
      body = h("div", { class: "error", role: "alert" },
        h("span", {}, `error: ${state.message}`), " ",
        h("button", { testid: `retry-${col}`, type: "button", onclick: () => loadColumn(col) }, "retry"));
    else {
      const ci = COLS.indexOf(col);
      const doingFull = (view.doing?.length ?? 0) >= WIP_LIMIT;
      body = h("ul", { class: "cards" }, cards!.map((c, i) => {
        if (c.id === null) return h("li", { class: "row pending" }, h("span", { testid: "card", class: "card" }, `${c.title} (adding…)`));
        const id = c.id;
        const label = `#${id} ${c.title} · ${c.done}/${c.total}`;
        const btn = (dir: "left" | "right" | "up" | "down", text: string, title: string, disabled: boolean) =>
          h("button", { testid: dir, type: "button", class: "mv", title, "aria-label": `${title}: ${label}`, disabled, onclick: () => move(id, dir) }, text);
        const leftCol = COLS[ci - 1], rightCol = COLS[ci + 1];
        const below = cards![i + 1];
        return h("li", { class: "row" + (selected === id ? " selected" : "") },
          h("button", { testid: "card", type: "button", class: "card", "aria-pressed": selected === id ? "true" : "false", onclick: () => select(id) }, label),
          h("span", { class: "moves" },
            leftCol && btn("left", "←", `Move to ${NAMES[leftCol]}`, !view[leftCol] || (leftCol === "doing" && doingFull)),
            rightCol && btn("right", "→", `Move to ${NAMES[rightCol]}`, !view[rightCol] || (rightCol === "doing" && doingFull)),
            i > 0 && btn("up", "↑", "Move up", false),
            below && below.id !== null && btn("down", "↓", "Move down", false),
          ));
      }));
    }
    const section = h("section", { testid: `col-${col}`, class: "col", "aria-label": NAMES[col] }, heading, body);
    if (col === "todo") {
      section.append(h("div", { class: "add" },
        newCard,
        h("button", { testid: "add-card", type: "button", onclick: () => addCard() }, "Add card"),
      ));
      if (addError) section.append(h("p", { testid: "add-error", class: "error", role: "alert" }, `add error: ${addError}`));
    }
    return section;
  }

  function renderDetail(view: Cols): HTMLElement {
    const found = selected === null ? null : findCard(view, selected);
    if (!found || found.card.id === null) return h("aside", { testid: "detail", class: "detail" }, h("p", { class: "muted" }, "select a card"));
    const card = found.card;
    const id = card.id!;
    let checklist: HTMLElement;
    if (!check || check.cardId !== id || check.status === "loading") checklist = h("div", { testid: "checklist" }, h("p", { class: "muted", role: "status" }, "loading checklist"));
    else if (check.status === "error")
      checklist = h("div", { testid: "checklist", class: "error", role: "alert" },
        h("span", {}, `checklist error: ${check.message}`), " ",
        h("button", { testid: "retry-checklist", type: "button", onclick: () => loadChecklist(id) }, "retry"));
    else {
      const items = viewItems() ?? [];
      const done = items.filter(i => i.done).length;
      checklist = h("div", { testid: "checklist" },
        h("ul", { class: "items" }, items.map(it => h("li", { class: "row" },
          h("span", { testid: "item" }, `${it.done ? "[x]" : "[ ]"} ${it.text}${it.id === null ? " (adding…)" : ""}`),
          it.id !== null && h("button", { testid: "toggle", type: "button", "aria-label": `Toggle ${it.text}`, onclick: () => toggle(it) }, "toggle"),
        ))),
        h("p", { testid: "progress" }, `${done}/${items.length} done`));
    }
    return h("aside", { testid: "detail", class: "detail" },
      h("h2", {}, `#${id} ${card.title}`),
      h("p", { class: "muted" }, `in ${NAMES[found.col]}`),
      h("div", { class: "add" }, titleInput, h("button", { testid: "rename", type: "button", onclick: () => rename() }, "Rename")),
      renameError && renameError.cardId === id && h("p", { class: "error", role: "alert" }, `rename error: ${renameError.message}`),
      h("button", { testid: "archive", type: "button", onclick: () => archive() }, "Archive"),
      h("h3", {}, "Checklist"),
      checklist,
      h("div", { class: "add" }, itemInput, h("button", { testid: "add-item", type: "button", onclick: () => addItem() }, "Add item")),
      itemError && itemError.cardId === id && h("p", { class: "error", role: "alert" }, `item error: ${itemError.message}`),
    );
  }

  function render() {
    if (!alive) return;
    const view = viewCols();
    swap(el, h("div", {},
      moveError !== null && h("p", { testid: "move-error", class: "error", role: "alert" }, `move error: ${moveError}`),
      archiveError !== null && h("p", { testid: "archive-error", class: "error", role: "alert" }, `archive error: ${archiveError}`),
      h("div", { class: "layout" },
        h("div", { class: "columns" }, COLS.map(c => renderColumn(c, view))),
        renderDetail(view)),
    ));
  }

  render();
  for (const c of COLS) loadColumn(c);
  return { el, destroy() { alive = false; } };
}

// ---------------------------------------------------------------------------
// Archive page

function archivePage(): Page {
  let alive = true;
  let token = 0;
  let state: { status: "loading" } | { status: "error"; message: string } | { status: "ok"; list: Archived[] } = { status: "loading" };
  const restoring = new Set<number>();
  let restoreError: string | null = null;
  const el = h("div", { class: "archive-page" });

  function load() {
    const t = ++token;
    state = { status: "loading" };
    render();
    let p: Promise<Archived[]>;
    try { p = api.fetchArchived(); } catch (e) { p = Promise.reject(e); }
    p.then(
      list => { if (alive && t === token) { state = { status: "ok", list: Array.isArray(list) ? list : [] }; render(); } },
      e => { if (alive && t === token) { state = { status: "error", message: message(e) }; render(); } },
    );
  }

  function restore(id: number) {
    if (restoring.has(id)) return;
    restoreError = null;
    restoring.add(id);
    render();
    let p: Promise<unknown>;
    try { p = api.restoreCard(id); } catch (e) { p = Promise.reject(e); }
    p.then(
      () => {
        if (!alive) return;
        restoring.delete(id);
        if (state.status === "ok") state.list = state.list.filter(a => a.id !== id);
        render();
      },
      e => {
        if (!alive) return;
        restoring.delete(id);
        restoreError = message(e);
        render();
      },
    );
  }

  function render() {
    if (!alive) return;
    let body: HTMLElement;
    if (state.status === "loading") body = h("div", { testid: "archived" }, h("p", { class: "muted", role: "status" }, "loading archive"));
    else if (state.status === "error")
      body = h("div", { testid: "archived", class: "error", role: "alert" },
        h("span", {}, `archive error: ${state.message}`), " ",
        h("button", { testid: "retry-archive", type: "button", onclick: () => load() }, "retry"));
    else {
      const rows = state.list.filter(a => !restoring.has(a.id));
      body = h("ul", { testid: "archived", class: "items" },
        rows.length ? rows.map(a => h("li", { class: "row" },
          h("span", { testid: "archived-card" }, `#${a.id} ${a.title}`),
          h("button", { testid: "restore", type: "button", "aria-label": `Restore #${a.id} ${a.title}`, onclick: () => restore(a.id) }, "restore"),
        )) : h("li", { class: "muted" }, "nothing archived"));
    }
    swap(el, h("div", {},
      h("h2", {}, "Archive"),
      restoreError !== null && h("p", { class: "error", role: "alert", testid: "restore-error" }, `restore error: ${restoreError}`),
      body));
  }

  load();
  return { el, destroy() { alive = false; } };
}

// ---------------------------------------------------------------------------
// App shell

const STYLE = `
.sb { font: 14px/1.4 system-ui, sans-serif; color: #1d1d1f; padding: 12px; }
.sb nav { display: flex; gap: 6px; margin-bottom: 12px; }
.sb nav button[aria-selected="true"] { font-weight: 600; border-bottom: 2px solid #3366cc; }
.sb .layout { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
.sb .columns { display: flex; gap: 12px; flex: 3 1 540px; }
.sb .col { flex: 1 1 0; background: #f3f4f6; border-radius: 6px; padding: 8px; min-width: 0; }
.sb .col h2, .sb .detail h2, .sb h2 { font-size: 15px; margin: 0 0 8px; }
.sb ul { list-style: none; margin: 0; padding: 0; }
.sb .row { display: flex; align-items: center; gap: 4px; margin-bottom: 4px; }
.sb .card { flex: 1; text-align: left; background: #fff; border: 1px solid #d0d4da; border-radius: 4px; padding: 6px; cursor: pointer; overflow-wrap: anywhere; }
.sb .row.selected .card { border-color: #3366cc; box-shadow: 0 0 0 1px #3366cc; }
.sb .row.pending .card { opacity: .6; cursor: default; }
.sb .moves { display: flex; gap: 2px; }
.sb .detail { flex: 1 1 260px; border: 1px solid #d0d4da; border-radius: 6px; padding: 10px; }
.sb .add { display: flex; gap: 4px; margin: 6px 0; }
.sb .add input { flex: 1; min-width: 0; }
.sb .error { color: #b3261e; }
.sb .muted { color: #666; }
`;

export default function mount(target?: HTMLElement | null) {
  let root = target ?? document.getElementById("app");
  if (!root) { root = document.createElement("div"); root.id = "app"; document.body.append(root); }
  const style = document.createElement("style");
  style.textContent = STYLE;
  document.head.append(style);

  type Tab = "board" | "archive";
  let tab: Tab | null = null;
  let page: Page | null = null;
  const tabBoard = h("button", { testid: "tab-board", type: "button", role: "tab", onclick: () => open("board") }, "Board");
  const tabArchive = h("button", { testid: "tab-archive", type: "button", role: "tab", onclick: () => open("archive") }, "Archive");
  const holder = h("main", {});
  root.replaceChildren(h("div", { class: "sb" }, h("nav", { role: "tablist" }, tabBoard, tabArchive), holder));

  function open(next: Tab) {
    if (tab === next) return;
    page?.destroy();
    tab = next;
    tabBoard.setAttribute("aria-selected", String(next === "board"));
    tabArchive.setAttribute("aria-selected", String(next === "archive"));
    page = next === "board" ? boardPage() : archivePage();
    holder.replaceChildren(page.el);
  }
  open("board");
}
