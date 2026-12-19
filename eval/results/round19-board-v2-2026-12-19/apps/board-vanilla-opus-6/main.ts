// Sprint board: a board page (three columns, a detail panel with a checklist) and an archive page.
//
// State model. Every collection that can change optimistically is kept as
//   confirmed base (what the server last told us) + an ordered list of the writes we sent.
// The screen is always the base with the writes replayed on top, in the order they were made.
// A declined write is dropped from the list (so it is undone without disturbing any other write still in flight);
// an accepted write is marked and folded into the base once every write before it has settled, which keeps the
// replay order equal to the order the server saw.

import * as api from "./api.js";
import type { Archived, Card, Column, Item } from "./api.js";

const COLUMNS: Column[] = ["todo", "doing", "done"];
const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// ---------------------------------------------------------------------------------------------------------------------
// DOM helpers (text only goes in through textContent, never innerHTML)

type Attrs = Record<string, string | boolean | number | undefined | null | EventListener>;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string | null | false | undefined)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, ""), v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== false && c !== undefined) el.append(c);
  return el;
}

/** Replace a container's children, keeping keyboard focus on the element with the same focus key if it still exists. */
function replaceChildren(container: HTMLElement, ...children: (Node | string)[]): void {
  const active = document.activeElement as HTMLElement | null;
  const key = active && container.contains(active) ? active.dataset.focus : undefined;
  container.replaceChildren(...children);
  if (key) {
    const next = container.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`);
    if (next && !(next as HTMLButtonElement).disabled) next.focus();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Board model

type Status = "pending" | "ok";
type BoardOp =
  | { t: "move"; id: number; col: Column; index: number; status: Status }
  | { t: "add"; key: string; title: string; id?: number; status: Status }
  | { t: "archive"; id: number; status: Status }
  | { t: "rename"; id: number; title: string; status: Status };

type ViewCard = { key: string; id: number | null; title: string; done: number; total: number; adding: boolean };
type Cols<T> = Record<Column, T[]>;

type ChkOp =
  | { t: "toggle"; itemId: number; done: boolean; status: Status }
  | { t: "add"; key: string; text: string; item?: Item; status: Status };
type ViewItem = { key: string; id: number | null; text: string; done: boolean; adding: boolean };

type ColumnState = { status: "loading" | "error" | "ready"; error: string; req: number };

let uid = 0;
const nextKey = (p: string) => `${p}${++uid}`;

function findCard<T extends { id: number | null }>(cols: Cols<T>, id: number): { col: Column; index: number } | null {
  for (const col of COLUMNS) {
    const index = cols[col].findIndex(c => c.id === id);
    if (index >= 0) return { col, index };
  }
  return null;
}

function applyBoardOp(cols: Cols<ViewCard>, op: BoardOp): void {
  switch (op.t) {
    case "move": {
      const at = findCard(cols, op.id);
      if (!at) return;
      const [card] = cols[at.col].splice(at.index, 1);
      const target = cols[op.col];
      target.splice(Math.max(0, Math.min(op.index, target.length)), 0, card);
      return;
    }
    case "add": {
      if (op.id !== undefined) {
        if (findCard(cols, op.id)) return;
        cols.todo.push({ key: `c${op.id}`, id: op.id, title: op.title, done: 0, total: 0, adding: false });
      } else {
        cols.todo.push({ key: op.key, id: null, title: op.title, done: 0, total: 0, adding: true });
      }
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
  }
}

function applyChkOp(items: ViewItem[], op: ChkOp): void {
  if (op.t === "toggle") {
    const i = items.findIndex(it => it.id === op.itemId);
    if (i >= 0) items[i] = { ...items[i], done: op.done };
  } else if (op.item) {
    if (!items.some(it => it.id === op.item!.id)) items.push({ key: `i${op.item.id}`, id: op.item.id, text: op.item.text, done: op.item.done, adding: false });
  } else {
    items.push({ key: op.key, id: null, text: op.text, done: false, adding: true });
  }
}

const toViewItem = (it: Item): ViewItem => ({ key: `i${it.id}`, id: it.id, text: it.text, done: it.done, adding: false });
const toViewCard = (c: Card): ViewCard => ({ key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total, adding: false });
const countItems = (items: { done: boolean }[]) => ({ done: items.filter(i => i.done).length, total: items.length });

function chkView(base: ViewItem[], ops: ChkOp[]): ViewItem[] {
  const items = base.map(i => ({ ...i }));
  for (const op of ops) applyChkOp(items, op);
  return items;
}

/** fold accepted writes at the front of the list into the base */
function fold<O extends { status: Status }>(ops: O[], apply: (op: O) => void): void {
  while (ops.length && ops[0].status === "ok") apply(ops.shift()!);
}

// ---------------------------------------------------------------------------------------------------------------------
// Board page

function boardPage(root: HTMLElement): () => void {
  let alive = true;

  const base: Cols<ViewCard> = { todo: [], doing: [], done: [] };
  const colState: Record<Column, ColumnState> = {
    todo: { status: "loading", error: "", req: 0 },
    doing: { status: "loading", error: "", req: 0 },
    done: { status: "loading", error: "", req: 0 },
  };
  const ops: BoardOp[] = [];
  let moveError = "";
  let addError = "";
  let archiveError = "";

  // checklists, per card: kept while the card is selected or has item writes in flight
  type Chk = { base: ViewItem[] | null; ops: ChkOp[] };
  const checklists = new Map<number, Chk>();

  let selected: number | null = null;
  let chkStatus: "loading" | "error" | "ready" = "loading";
  let chkError = "";
  let chkReq = 0;
  let renameError = "";
  let itemError = "";

  // ---- derived view

  function boardView(): Cols<ViewCard> {
    const cols: Cols<ViewCard> = { todo: base.todo.map(c => ({ ...c })), doing: base.doing.map(c => ({ ...c })), done: base.done.map(c => ({ ...c })) };
    for (const op of ops) applyBoardOp(cols, op);
    // checklist writes not yet folded change the card's counts too
    for (const [id, chk] of checklists) {
      if (!chk.base || !chk.ops.length) continue;
      const before = countItems(chk.base), after = countItems(chkView(chk.base, chk.ops));
      const at = findCard(cols, id);
      if (!at) continue;
      const c = cols[at.col][at.index];
      cols[at.col][at.index] = { ...c, done: c.done + after.done - before.done, total: c.total + after.total - before.total };
    }
    return cols;
  }

  function foldBoard(): void {
    fold(ops, op => applyBoardOp(base, op));
  }

  function foldChecklist(cardId: number): void {
    const chk = checklists.get(cardId);
    if (!chk) return;
    fold(chk.ops, op => {
      if (!chk.base) return;
      const before = countItems(chk.base);
      applyChkOp(chk.base, op);
      const after = countItems(chk.base);
      const at = findCard(base, cardId);
      if (at) {
        const c = base[at.col][at.index];
        base[at.col][at.index] = { ...c, done: c.done + after.done - before.done, total: c.total + after.total - before.total };
      }
    });
    if (!chk.ops.length && cardId !== selected) checklists.delete(cardId);
  }

  // ---- loading

  function loadColumn(col: Column): void {
    const st = colState[col];
    const req = ++st.req;
    st.status = "loading";
    st.error = "";
    render();
    api.fetchCards(col).then(
      cards => {
        if (!alive || req !== st.req) return;
        base[col] = cards.map(toViewCard);
        st.status = "ready";
        render();
      },
      e => {
        if (!alive || req !== st.req) return;
        st.status = "error";
        st.error = message(e);
        render();
      },
    );
  }

  function loadChecklist(cardId: number): void {
    const req = ++chkReq;
    chkStatus = "loading";
    chkError = "";
    api.fetchChecklist(cardId).then(
      items => {
        if (!alive || req !== chkReq || selected !== cardId) return;
        let chk = checklists.get(cardId);
        if (!chk) checklists.set(cardId, (chk = { base: null, ops: [] }));
        chk.base = items.map(toViewItem);
        // the checklist is the truth for the card's counts
        const at = findCard(base, cardId);
        if (at) base[at.col][at.index] = { ...base[at.col][at.index], ...countItems(items) };
        chkStatus = "ready";
        render();
      },
      e => {
        if (!alive || req !== chkReq || selected !== cardId) return;
        chkStatus = "error";
        chkError = message(e);
        render();
      },
    );
  }

  // ---- actions

  function select(id: number): void {
    if (selected === id) return;
    const prev = selected;
    selected = id;
    renameError = "";
    itemError = "";
    titleInput.value = "";
    itemInput.value = "";
    if (prev !== null) {
      const old = checklists.get(prev);
      if (old && !old.ops.length) checklists.delete(prev);
    }
    loadChecklist(id);
    render();
  }

  function deselect(): void {
    const prev = selected;
    selected = null;
    chkReq++;
    renameError = "";
    itemError = "";
    titleInput.value = "";
    itemInput.value = "";
    if (prev !== null) {
      const old = checklists.get(prev);
      if (old && !old.ops.length) checklists.delete(prev);
    }
  }

  function move(id: number, col: Column, index: number): void {
    moveError = "";
    const op: BoardOp = { t: "move", id, col, index, status: "pending" };
    ops.push(op);
    render();
    api.moveCard(id, col, index).then(
      () => {
        if (!alive) return;
        op.status = "ok";
        foldBoard();
        render();
      },
      e => {
        if (!alive) return;
        ops.splice(ops.indexOf(op), 1);
        foldBoard();
        moveError = `move error: ${message(e)}`;
        render();
      },
    );
  }

  function addCard(): void {
    const title = newCardInput.value.trim();
    if (!title || colState.todo.status !== "ready") return;
    addError = "";
    newCardInput.value = "";
    const op: BoardOp & { t: "add" } = { t: "add", key: nextKey("new"), title, status: "pending" };
    ops.push(op);
    render();
    api.addCard("todo", title).then(
      res => {
        if (!alive) return;
        op.id = res.id;
        op.title = res.title ?? title;
        op.status = "ok";
        foldBoard();
        render();
      },
      e => {
        if (!alive) return;
        ops.splice(ops.indexOf(op), 1);
        foldBoard();
        addError = `add error: ${message(e)}`;
        render();
      },
    );
  }

  function rename(): void {
    const id = selected;
    const title = titleInput.value.trim();
    if (id === null || !title) return;
    renameError = "";
    const op: BoardOp = { t: "rename", id, title, status: "pending" };
    ops.push(op);
    render();
    api.renameCard(id, title).then(
      () => {
        if (!alive) return;
        op.status = "ok";
        foldBoard();
        render();
      },
      e => {
        if (!alive) return;
        ops.splice(ops.indexOf(op), 1);
        foldBoard();
        if (selected === id) renameError = `rename error: ${message(e)}`;
        render();
      },
    );
  }

  function archive(): void {
    const id = selected;
    if (id === null) return;
    archiveError = "";
    const op: BoardOp = { t: "archive", id, status: "pending" };
    ops.push(op);
    deselect();
    render();
    api.archiveCard(id).then(
      () => {
        if (!alive) return;
        op.status = "ok";
        foldBoard();
        render();
      },
      e => {
        if (!alive) return;
        ops.splice(ops.indexOf(op), 1);
        foldBoard();
        archiveError = `archive error: ${message(e)}`;
        render();
      },
    );
  }

  function chkWrite(cardId: number, op: ChkOp, send: () => Promise<unknown>, onOk?: (res: unknown) => void): void {
    const chk = checklists.get(cardId);
    if (!chk) return;
    itemError = "";
    chk.ops.push(op);
    render();
    send().then(
      res => {
        if (!alive) return;
        onOk?.(res);
        op.status = "ok";
        foldChecklist(cardId);
        render();
      },
      e => {
        if (!alive) return;
        const c = checklists.get(cardId);
        if (c) {
          const i = c.ops.indexOf(op);
          if (i >= 0) c.ops.splice(i, 1);
          foldChecklist(cardId);
        }
        if (selected === cardId) itemError = `item error: ${message(e)}`;
        render();
      },
    );
  }

  function toggle(cardId: number, item: ViewItem): void {
    if (item.id === null) return;
    const itemId = item.id, done = !item.done;
    chkWrite(cardId, { t: "toggle", itemId, done, status: "pending" }, () => api.toggleItem(cardId, itemId, done));
  }

  function addItem(): void {
    const cardId = selected;
    const text = itemInput.value.trim();
    if (cardId === null || !text || chkStatus !== "ready") return;
    itemInput.value = "";
    const op: ChkOp & { t: "add" } = { t: "add", key: nextKey("item"), text, status: "pending" };
    chkWrite(cardId, op, () => api.addItem(cardId, text), res => { op.item = res as Item; });
  }

  // ---- static structure

  const colEls = {} as Record<Column, { head: HTMLElement; body: HTMLElement }>;
  const newCardInput = h("input", { type: "text", "data-testid": "new-card", placeholder: "New card title", "aria-label": "New card title", maxlength: 200 });
  const addCardButton = h("button", { type: "submit", "data-testid": "add-card" }, "Add card");
  const addErrorEl = h("div", { class: "error", role: "alert" });
  const moveErrorEl = h("div", { class: "error", role: "alert" });
  const archiveErrorEl = h("div", { class: "error", role: "alert" });

  const columnsEl = h("div", { class: "columns" });
  for (const col of COLUMNS) {
    const head = h("h2", { "data-testid": `head-${col}`, class: "col-head" });
    const body = h("div", { class: "col-body" });
    const section = h("section", { "data-testid": `col-${col}`, class: "column", "aria-label": COLUMN_NAME[col] }, head, body);
    if (col === "todo") {
      section.append(
        h("form", { class: "inline-form", onsubmit: (e: Event) => { e.preventDefault(); addCard(); } }, newCardInput, addCardButton),
        addErrorEl,
      );
    }
    colEls[col] = { head, body };
    columnsEl.append(section);
  }

  const titleInput = h("input", { type: "text", "data-testid": "title-input", placeholder: "New title", "aria-label": "New title", maxlength: 200 });
  const itemInput = h("input", { type: "text", "data-testid": "item-input", placeholder: "New item", "aria-label": "New checklist item", maxlength: 200 });
  const detailPlaceholder = h("p", { class: "muted" }, "select a card");
  const detailHead = h("h2", { class: "detail-title" });
  const detailWhere = h("p", { class: "muted" });
  const renameErrorEl = h("div", { class: "error", role: "alert" });
  const checklistEl = h("div", { "data-testid": "checklist", class: "checklist" });
  const itemErrorEl = h("div", { class: "error", role: "alert" });
  const detailBody = h(
    "div",
    {},
    detailHead,
    detailWhere,
    h("form", { class: "inline-form", onsubmit: (e: Event) => { e.preventDefault(); rename(); } }, titleInput, h("button", { type: "submit", "data-testid": "rename" }, "Rename")),
    renameErrorEl,
    h("button", { type: "button", "data-testid": "archive", class: "danger", onclick: () => archive() }, "Archive"),
    h("h3", {}, "Checklist"),
    checklistEl,
    h("form", { class: "inline-form", onsubmit: (e: Event) => { e.preventDefault(); addItem(); } }, itemInput, h("button", { type: "submit", "data-testid": "add-item" }, "Add item")),
    itemErrorEl,
  );
  const detailEl = h("aside", { "data-testid": "detail", class: "detail", "aria-label": "Card detail" }, detailPlaceholder);

  const pageEl = h("div", { class: "board" }, h("div", { class: "board-main" }, moveErrorEl, archiveErrorEl, columnsEl), detailEl);
  root.append(pageEl);

  // ---- render

  function setError(el: HTMLElement, text: string, testid?: string): void {
    el.textContent = text;
    el.hidden = !text;
    if (testid) {
      if (text) el.setAttribute("data-testid", testid);
      else el.removeAttribute("data-testid");
    }
  }

  function render(): void {
    if (!alive) return;
    const view = boardView();
    const doingFull = view.doing.length >= WIP_LIMIT;

    for (const [ci, col] of COLUMNS.entries()) {
      const st = colState[col];
      const { head, body } = colEls[col];
      if (st.status === "loading") {
        head.textContent = COLUMN_NAME[col];
        replaceChildren(body, h("p", { class: "muted" }, "loading"));
        continue;
      }
      if (st.status === "error") {
        head.textContent = COLUMN_NAME[col];
        replaceChildren(body, h("p", { class: "error" }, `error: ${st.error}`),
          h("button", { type: "button", "data-testid": `retry-${col}`, "data-focus": `retry-${col}`, onclick: () => loadColumn(col) }, "Retry"));
        continue;
      }
      const cards = view[col];
      head.textContent = `${COLUMN_NAME[col]} (${cards.length})`;
      const left = ci > 0 ? COLUMNS[ci - 1] : null;
      const right = ci < COLUMNS.length - 1 ? COLUMNS[ci + 1] : null;
      const list = h("ul", { class: "cards" });
      cards.forEach((c, i) => {
        if (c.id === null) {
          list.append(h("li", { class: "card-row adding" }, h("div", { "data-testid": "card", class: "card" }, `${c.title} (adding…)`)));
          return;
        }
        const id = c.id;
        const blocked = (to: Column) => colState[to].status !== "ready" || (to === "doing" && doingFull);
        const btn = (dir: string, label: string, text: string, onclick: () => void, disabled = false) =>
          h("button", { type: "button", "data-testid": dir, "data-focus": `${c.key}:${dir}`, "aria-label": label, title: label, disabled, onclick }, text);
        const card = h("div", {
          "data-testid": "card", class: "card", role: "button", tabindex: 0, "data-focus": `${c.key}:card`,
          "aria-pressed": selected === id ? "true" : "false",
          onclick: () => select(id),
          onkeydown: (e: Event) => { const k = (e as KeyboardEvent).key; if (k === "Enter" || k === " ") { e.preventDefault(); select(id); } },
        }, `#${id} ${c.title} · ${c.done}/${c.total}`);
        list.append(h("li", { class: `card-row${selected === id ? " selected" : ""}` }, card, h("span", { class: "moves" },
          left ? btn("left", `Move to ${COLUMN_NAME[left]}`, "←", () => move(id, left, view[left].length), blocked(left)) : null,
          i > 0 ? btn("up", "Move up", "↑", () => move(id, col, i - 1)) : null,
          i < cards.length - 1 ? btn("down", "Move down", "↓", () => move(id, col, i + 1)) : null,
          right ? btn("right", `Move to ${COLUMN_NAME[right]}`, "→", () => move(id, right, view[right].length), blocked(right)) : null,
        )));
      });
      replaceChildren(body, list);
    }
    addCardButton.disabled = colState.todo.status !== "ready";
    setError(moveErrorEl, moveError, "move-error");
    setError(addErrorEl, addError, "add-error");
    setError(archiveErrorEl, archiveError, "archive-error");

    // detail
    const at = selected !== null ? findCard(view, selected) : null;
    if (selected === null || !at) {
      if (detailEl.firstChild !== detailPlaceholder || detailEl.childNodes.length !== 1) detailEl.replaceChildren(detailPlaceholder);
      return;
    }
    const cardId = selected;
    const card = view[at.col][at.index];
    if (detailEl.firstChild !== detailBody) detailEl.replaceChildren(detailBody);
    detailHead.textContent = `#${cardId} ${card.title}`;
    detailWhere.textContent = `in ${COLUMN_NAME[at.col]}`;
    setError(renameErrorEl, renameError, "rename-error");
    setError(itemErrorEl, itemError, "item-error");

    const chk = checklists.get(cardId);
    if (chkStatus === "loading" || !chk || !chk.base) {
      replaceChildren(checklistEl, h("p", { class: "muted" }, chkStatus === "error" ? `checklist error: ${chkError}` : "loading checklist"));
      if (chkStatus === "error") checklistEl.append(h("button", { type: "button", "data-testid": "retry-checklist", onclick: () => { loadChecklist(cardId); render(); } }, "Retry"));
    } else {
      const items = chkView(chk.base, chk.ops);
      const list = h("ul", { class: "items" });
      for (const it of items) {
        const mark = it.done ? "[x]" : "[ ]";
        list.append(h("li", { class: "item-row" },
          h("span", { "data-testid": "item", class: it.done ? "item done" : "item" }, it.adding ? `${mark} ${it.text} (adding…)` : `${mark} ${it.text}`),
          it.adding ? null : h("button", { type: "button", "data-testid": "toggle", "data-focus": `${it.key}:toggle`, "aria-label": `Toggle ${it.text}`, onclick: () => toggle(cardId, it) }, it.done ? "Undo" : "Done")));
      }
      const n = countItems(items);
      replaceChildren(checklistEl, list, h("p", { "data-testid": "progress", class: "progress" }, `${n.done}/${n.total} done`));
    }
  }

  for (const col of COLUMNS) loadColumn(col);
  render();

  return () => {
    alive = false;
    pageEl.remove();
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Archive page

function archivePage(root: HTMLElement): () => void {
  let alive = true;
  let status: "loading" | "error" | "ready" = "loading";
  let error = "";
  let req = 0;
  let base: Archived[] = [];
  const ops: { id: number; status: Status }[] = [];
  let restoreError = "";

  const listEl = h("div", { "data-testid": "archived", class: "archived" });
  const restoreErrorEl = h("div", { class: "error", role: "alert" });
  const pageEl = h("section", { class: "archive-page", "aria-label": "Archive" }, h("h2", {}, "Archive"), restoreErrorEl, listEl);
  root.append(pageEl);

  function load(): void {
    const r = ++req;
    status = "loading";
    error = "";
    render();
    api.fetchArchived().then(
      list => { if (!alive || r !== req) return; base = list; status = "ready"; render(); },
      e => { if (!alive || r !== req) return; status = "error"; error = message(e); render(); },
    );
  }

  function restore(id: number): void {
    restoreError = "";
    const op = { id, status: "pending" as Status };
    ops.push(op);
    render();
    api.restoreCard(id).then(
      () => {
        if (!alive) return;
        op.status = "ok";
        fold(ops, o => { base = base.filter(c => c.id !== o.id); });
        render();
      },
      e => {
        if (!alive) return;
        ops.splice(ops.indexOf(op), 1);
        fold(ops, o => { base = base.filter(c => c.id !== o.id); });
        restoreError = `restore error: ${message(e)}`;
        render();
      },
    );
  }

  function render(): void {
    if (!alive) return;
    restoreErrorEl.textContent = restoreError;
    restoreErrorEl.hidden = !restoreError;
    if (restoreError) restoreErrorEl.setAttribute("data-testid", "restore-error");
    else restoreErrorEl.removeAttribute("data-testid");
    if (status === "loading") { replaceChildren(listEl, h("p", { class: "muted" }, "loading archive")); return; }
    if (status === "error") {
      replaceChildren(listEl, h("p", { class: "error" }, `archive error: ${error}`),
        h("button", { type: "button", "data-testid": "retry-archive", "data-focus": "retry-archive", onclick: () => load() }, "Retry"));
      return;
    }
    const gone = new Set(ops.map(o => o.id));
    const rows = base.filter(c => !gone.has(c.id));
    const list = h("ul", { class: "cards" });
    for (const c of rows) {
      list.append(h("li", { class: "card-row" },
        h("span", { "data-testid": "archived-card", class: "card" }, `#${c.id} ${c.title}`),
        h("button", { type: "button", "data-testid": "restore", "data-focus": `a${c.id}:restore`, onclick: () => restore(c.id) }, "Restore")));
    }
    replaceChildren(listEl, rows.length ? list : h("p", { class: "muted" }, "nothing archived"));
  }

  load();

  return () => {
    alive = false;
    pageEl.remove();
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// App shell

const CSS_TEXT = `
:root { color-scheme: light dark; --fg: #1d1d1f; --bg: #f6f6f7; --panel: #fff; --line: #d9d9de; --muted: #6b6b73; --accent: #2f5bd3; --danger: #b3261e; }
@media (prefers-color-scheme: dark) { :root { --fg: #ececef; --bg: #151517; --panel: #1f1f23; --line: #36363d; --muted: #9a9aa3; --accent: #8aa8ff; --danger: #ff8a80; } }
body { margin: 0; background: var(--bg); color: var(--fg); font: 14px/1.4 system-ui, sans-serif; }
.app { padding: 16px; max-width: 1200px; margin: 0 auto; }
.tabs { display: flex; gap: 4px; margin-bottom: 16px; border-bottom: 1px solid var(--line); }
.tabs button { border: 0; background: none; color: var(--muted); padding: 8px 14px; font: inherit; cursor: pointer; border-bottom: 2px solid transparent; }
.tabs button[aria-selected="true"] { color: var(--fg); border-bottom-color: var(--accent); }
.board { display: grid; grid-template-columns: 1fr 300px; gap: 16px; }
@media (max-width: 860px) { .board { grid-template-columns: 1fr; } }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 600px) { .columns { grid-template-columns: 1fr; } }
.column, .detail, .archive-page { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px; min-width: 0; }
h2 { font-size: 15px; margin: 0 0 8px; } h3 { font-size: 13px; margin: 16px 0 6px; color: var(--muted); }
.cards, .items { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.card-row { display: flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; }
.card-row.selected { border-color: var(--accent); }
.card-row.adding { opacity: .6; }
.card { flex: 1; min-width: 0; overflow-wrap: anywhere; cursor: pointer; }
.adding .card { cursor: default; }
.moves { display: flex; gap: 2px; }
.moves button { padding: 2px 6px; }
button { font: inherit; cursor: pointer; }
button:disabled { cursor: not-allowed; opacity: .45; }
.inline-form { display: flex; gap: 6px; margin-top: 10px; }
.inline-form input { flex: 1; min-width: 0; padding: 5px 8px; font: inherit; }
.error { color: var(--danger); margin: 6px 0; }
.error[hidden] { display: none; }
.muted { color: var(--muted); margin: 4px 0; }
.item-row { display: flex; align-items: center; gap: 6px; }
.item { flex: 1; font-family: ui-monospace, monospace; overflow-wrap: anywhere; }
.progress { color: var(--muted); margin: 8px 0 0; }
.danger { margin-top: 10px; color: var(--danger); }
`;

export default function mount(root: HTMLElement): void {
  if (!document.getElementById("board-style")) document.head.append(h("style", { id: "board-style" }, CSS_TEXT));

  type Page = "board" | "archive";
  let page: Page | null = null;
  let unmount: (() => void) | null = null;

  const tabBoard = h("button", { type: "button", role: "tab", "data-testid": "tab-board", onclick: () => open("board") }, "Board");
  const tabArchive = h("button", { type: "button", role: "tab", "data-testid": "tab-archive", onclick: () => open("archive") }, "Archive");
  const content = h("main", {});
  root.replaceChildren(h("div", { class: "app" }, h("nav", { class: "tabs", role: "tablist" }, tabBoard, tabArchive), content));

  function open(next: Page): void {
    if (page === next) return;
    unmount?.();
    page = next;
    tabBoard.setAttribute("aria-selected", String(next === "board"));
    tabArchive.setAttribute("aria-selected", String(next === "archive"));
    unmount = next === "board" ? boardPage(content) : archivePage(content);
  }

  open("board");
}
