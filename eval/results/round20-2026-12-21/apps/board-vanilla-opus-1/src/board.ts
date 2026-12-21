// The board page: three columns, the detail panel and its checklist.
//
// State model: what the server last told us (`base`) plus a list of our own writes that the server has not answered
// yet (`ops`). The screen is always base + ops replayed in order, so a declined write is undone by dropping its op,
// without disturbing other writes still in flight. An accepted write is folded into base. Once no write is out, the
// board re-asks the server (it is shared), and drops any answer that a newer write of ours may have made stale.

import * as api from "./api.js";
import type { Card, Column, Item } from "./api.js";
import { Page, attempt, errorMessage, h, replaceChildren } from "./dom.js";

const COLS: readonly Column[] = ["todo", "doing", "done"];
const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type ColState = { status: "loading" | "error" | "ready"; error: string; cards: Card[]; req: number };

type Op =
  | { kind: "move"; id: number; col: Column; index: number }
  | { kind: "add"; key: number; title: string }
  | { kind: "rename"; id: number; title: string }
  | { kind: "archive"; id: number }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean; delta: number }
  | { kind: "addItem"; cardId: number; key: number; text: string };

type DCard = { id: number | null; key: string; title: string; done: number; total: number };
type DItem = { id: number | null; key: string; text: string; done: boolean };

type Checklist = { cardId: number; status: "loading" | "error" | "ready"; error: string; items: Item[]; req: number };

const isCol = (v: unknown): v is Column => v === "todo" || v === "doing" || v === "done";
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const cloneCard = (c: Card): Card => ({ id: c.id, title: c.title, done: c.done, total: c.total });

export function boardPage(): Page {
  let disposed = false;
  let reqSeq = 0;
  let keySeq = 0;

  const cols: Record<Column, ColState> = {
    todo: { status: "loading", error: "", cards: [], req: 0 },
    doing: { status: "loading", error: "", cards: [], req: 0 },
    done: { status: "loading", error: "", cards: [], req: 0 },
  };
  const ops: Op[] = [];
  let inflight = 0; // writes not yet answered
  let writesStarted = 0; // bumps on every write; a fetch asked before a write may be stale
  let boardDirty = false;
  let checklistDirty = false;

  let selectedId: number | null = null;
  let checklist: Checklist | null = null;

  let moveError = "";
  let addError = "";
  let archiveError = "";
  let renameError = "";
  let itemError = "";

  // ---------- derived view ----------

  function findCard(view: Record<Column, DCard[]>, id: number): { col: Column; index: number } | null {
    for (const c of COLS) {
      const i = view[c].findIndex(x => x.id === id);
      if (i >= 0) return { col: c, index: i };
    }
    return null;
  }

  function view(): Record<Column, DCard[]> {
    const v: Record<Column, DCard[]> = { todo: [], doing: [], done: [] };
    for (const c of COLS) {
      if (cols[c].status === "ready") v[c] = cols[c].cards.map(x => ({ ...x, key: `c${x.id}` }));
    }
    for (const op of ops) {
      switch (op.kind) {
        case "move": {
          const at = findCard(v, op.id);
          if (!at) break;
          const [card] = v[at.col].splice(at.index, 1);
          v[op.col].splice(clamp(op.index, 0, v[op.col].length), 0, card);
          break;
        }
        case "add":
          v.todo.push({ id: null, key: `a${op.key}`, title: op.title, done: 0, total: 0 });
          break;
        case "rename": {
          const at = findCard(v, op.id);
          if (at) v[at.col][at.index].title = op.title;
          break;
        }
        case "archive": {
          const at = findCard(v, op.id);
          if (at) v[at.col].splice(at.index, 1);
          break;
        }
        case "toggle": {
          const at = findCard(v, op.cardId);
          if (at) v[at.col][at.index].done += op.delta;
          break;
        }
        case "addItem": {
          const at = findCard(v, op.cardId);
          if (at) v[at.col][at.index].total += 1;
          break;
        }
      }
    }
    return v;
  }

  function itemsView(): DItem[] {
    if (!checklist || checklist.status !== "ready") return [];
    const cl = checklist;
    const items: DItem[] = cl.items.map(i => ({ id: i.id, key: `i${i.id}`, text: i.text, done: i.done }));
    for (const op of ops) {
      if (op.kind === "toggle" && op.cardId === cl.cardId) {
        const it = items.find(i => i.id === op.itemId);
        if (it) it.done = op.done;
      } else if (op.kind === "addItem" && op.cardId === cl.cardId) {
        items.push({ id: null, key: `n${op.key}`, text: op.text, done: false });
      }
    }
    return items;
  }

  // ---------- server reads ----------

  function loadColumn(c: Column): void {
    const st = cols[c];
    st.status = "loading";
    st.error = "";
    st.cards = [];
    const req = (st.req = ++reqSeq);
    const gen = writesStarted;
    attempt(() => api.fetchCards(c)).then(
      cards => {
        if (disposed || st.req !== req) return;
        st.status = "ready";
        st.cards = sanitizeCards(cards);
        if (gen !== writesStarted) boardDirty = true; // a write of ours may have crossed this answer
        maybeRefresh();
        render();
      },
      e => {
        if (disposed || st.req !== req) return;
        st.status = "error";
        st.error = errorMessage(e);
        render();
      },
    );
  }

  function sanitizeCards(cards: unknown): Card[] {
    if (!Array.isArray(cards)) return [];
    const seen = new Set<number>();
    const out: Card[] = [];
    for (const c of cards as Card[]) {
      if (!c || typeof c.id !== "number" || seen.has(c.id)) continue;
      seen.add(c.id);
      out.push({
        id: c.id,
        title: String(c.title ?? ""),
        done: Number.isFinite(c.done) ? c.done : 0,
        total: Number.isFinite(c.total) ? c.total : 0,
      });
    }
    return out;
  }

  function sanitizeItems(items: unknown): Item[] {
    if (!Array.isArray(items)) return [];
    return (items as Item[])
      .filter(i => i && typeof i.id === "number")
      .map(i => ({ id: i.id, text: String(i.text ?? ""), done: !!i.done }));
  }

  function loadChecklist(cardId: number): void {
    const req = ++reqSeq;
    const cl: Checklist = { cardId, status: "loading", error: "", items: [], req };
    checklist = cl;
    const gen = writesStarted;
    attempt(() => api.fetchChecklist(cardId)).then(
      items => {
        if (disposed || checklist !== cl || cl.req !== req) return;
        cl.status = "ready";
        cl.items = sanitizeItems(items);
        if (gen !== writesStarted && ops.some(o => (o.kind === "toggle" || o.kind === "addItem") && o.cardId === cardId)) {
          checklistDirty = true;
        }
        maybeRefresh();
        render();
      },
      e => {
        if (disposed || checklist !== cl || cl.req !== req) return;
        cl.status = "error";
        cl.error = errorMessage(e);
        render();
      },
    );
  }

  /** Once none of our writes is out, re-ask what they touched: the board is shared and the server has the last word. */
  function maybeRefresh(): void {
    if (disposed || inflight > 0) return;
    const gen = writesStarted;
    if (boardDirty) {
      boardDirty = false;
      for (const c of COLS) {
        const st = cols[c];
        if (st.status !== "ready") continue;
        const req = (st.req = ++reqSeq);
        attempt(() => api.fetchCards(c)).then(
          cards => {
            if (disposed || st.req !== req || st.status !== "ready") return;
            if (gen !== writesStarted) return; // stale: a newer write will trigger another refresh
            st.cards = sanitizeCards(cards);
            render();
          },
          () => {
            /* keep showing what we have; the next refresh will try again */
          },
        );
      }
    }
    if (checklistDirty) {
      checklistDirty = false;
      const cl = checklist;
      if (cl && cl.status === "ready") {
        const req = (cl.req = ++reqSeq);
        attempt(() => api.fetchChecklist(cl.cardId)).then(
          items => {
            if (disposed || checklist !== cl || cl.req !== req || gen !== writesStarted) return;
            cl.items = sanitizeItems(items);
            render();
          },
          () => {},
        );
      }
    }
  }

  // ---------- writes ----------

  function write<T>(op: Op, call: () => Promise<T>, ok: (r: T) => void, fail: (msg: string) => void): void {
    ops.push(op);
    inflight++;
    writesStarted++;
    render();
    attempt(call).then(
      r => settle(() => ok(r)),
      e => settle(() => fail(errorMessage(e))),
    );
    function settle(then: () => void): void {
      if (disposed) return;
      const i = ops.indexOf(op);
      if (i >= 0) ops.splice(i, 1);
      inflight--;
      then();
      boardDirty = true;
      if (op.kind === "toggle" || op.kind === "addItem") {
        if (checklist && checklist.cardId === op.cardId) checklistDirty = true;
      }
      maybeRefresh();
      render();
    }
  }

  function baseFind(id: number): { col: Column; index: number } | null {
    for (const c of COLS) {
      if (cols[c].status !== "ready") continue;
      const i = cols[c].cards.findIndex(x => x.id === id);
      if (i >= 0) return { col: c, index: i };
    }
    return null;
  }

  function doMove(id: number, col: Column, index: number): void {
    moveError = "";
    write(
      { kind: "move", id, col, index },
      () => api.moveCard(id, col, index),
      r => {
        const to = r && isCol(r.column) ? r.column : col;
        const at = r && typeof r.index === "number" ? r.index : index;
        const from = baseFind(id);
        if (!from) return;
        const [card] = cols[from.col].cards.splice(from.index, 1);
        if (cols[to].status === "ready") cols[to].cards.splice(clamp(at, 0, cols[to].cards.length), 0, card);
      },
      msg => {
        moveError = `move error: ${msg}`;
      },
    );
  }

  function doAddCard(title: string): void {
    addError = "";
    const key = ++keySeq;
    write(
      { kind: "add", key, title },
      () => api.addCard("todo", title),
      r => {
        if (!r || typeof r.id !== "number") return;
        if (cols.todo.status === "ready" && !baseFind(r.id)) {
          cols.todo.cards.push({ id: r.id, title: typeof r.title === "string" ? r.title : title, done: 0, total: 0 });
        }
      },
      msg => {
        addError = `add error: ${msg}`;
      },
    );
  }

  function doRename(id: number, title: string): void {
    renameError = "";
    write(
      { kind: "rename", id, title },
      () => api.renameCard(id, title),
      r => {
        const at = baseFind(id);
        if (at) cols[at.col].cards[at.index].title = r && typeof r.title === "string" ? r.title : title;
      },
      msg => {
        if (selectedId === id) renameError = `rename error: ${msg}`;
      },
    );
  }

  function doArchive(id: number): void {
    archiveError = "";
    select(null);
    write(
      { kind: "archive", id },
      () => api.archiveCard(id),
      () => {
        const at = baseFind(id);
        if (at) cols[at.col].cards.splice(at.index, 1);
      },
      msg => {
        archiveError = `archive error: ${msg}`;
      },
    );
  }

  function doToggle(cardId: number, itemId: number, done: boolean): void {
    itemError = "";
    const delta = done ? 1 : -1;
    write(
      { kind: "toggle", cardId, itemId, done, delta },
      () => api.toggleItem(cardId, itemId, done),
      r => {
        const at = baseFind(cardId);
        if (at) {
          const c = cols[at.col].cards[at.index];
          c.done = clamp(c.done + delta, 0, c.total);
        }
        if (checklist && checklist.cardId === cardId && checklist.status === "ready") {
          const it = checklist.items.find(i => i.id === itemId);
          if (it) it.done = r && typeof r.done === "boolean" ? r.done : done;
        }
      },
      msg => {
        if (selectedId === cardId) itemError = `item error: ${msg}`;
      },
    );
  }

  function doAddItem(cardId: number, text: string): void {
    itemError = "";
    const key = ++keySeq;
    write(
      { kind: "addItem", cardId, key, text },
      () => api.addItem(cardId, text),
      r => {
        const at = baseFind(cardId);
        if (at) cols[at.col].cards[at.index].total += 1;
        if (checklist && checklist.cardId === cardId && checklist.status === "ready" && r && typeof r.id === "number") {
          if (!checklist.items.some(i => i.id === r.id)) {
            checklist.items.push({ id: r.id, text: typeof r.text === "string" ? r.text : text, done: !!r.done });
          }
        }
      },
      msg => {
        if (selectedId === cardId) itemError = `item error: ${msg}`;
      },
    );
  }

  function select(id: number | null): void {
    if (id === selectedId) return;
    selectedId = id;
    renameError = "";
    itemError = "";
    titleInput.value = "";
    itemInput.value = "";
    checklistDirty = false;
    checklist = null;
    if (id !== null) loadChecklist(id);
  }

  // ---------- DOM ----------

  const newCardInput = h("input", { testid: "new-card", type: "text", placeholder: "New card title", "aria-label": "New card title", maxlength: "200" });
  const addErrorEl = h("div", { class: "error", role: "alert" });
  const colEls = {} as Record<Column, { head: HTMLElement; body: HTMLElement }>;
  const columnsEl = h("div", { class: "columns" });
  for (const c of COLS) {
    const head = h("h2", { testid: `head-${c}`, class: "col-head" }, NAMES[c]);
    const body = h("div", { class: "col-body" });
    const colEl = h("section", { testid: `col-${c}`, class: "col", "aria-label": NAMES[c] }, head, body);
    colEls[c] = { head, body };
    if (c === "todo") colEl.appendChild(addForm());
    columnsEl.appendChild(colEl);
  }

  function addForm(): HTMLElement {
    const form = h("form", { class: "add-form" }, newCardInput, h("button", { testid: "add-card", type: "submit" }, "Add card"));
    form.addEventListener("submit", e => {
      e.preventDefault();
      const title = newCardInput.value.trim();
      if (!title) return;
      newCardInput.value = "";
      doAddCard(title);
    });
    const wrap = h("div", {}, form, addErrorEl);
    return wrap;
  }

  const messagesEl = h("div", { class: "messages" });

  // detail
  const titleInput = h("input", { testid: "title-input", type: "text", placeholder: "New title", "aria-label": "New title", maxlength: "200" });
  const itemInput = h("input", { testid: "item-input", type: "text", placeholder: "New item", "aria-label": "New checklist item", maxlength: "200" });
  const detailTitle = h("h2", { class: "detail-title" });
  const detailWhere = h("div", { class: "detail-where" });
  const renameErrorEl = h("div", { class: "error", role: "alert" });
  const itemErrorEl = h("div", { class: "error", role: "alert" });
  const checklistEl = h("div", { testid: "checklist", class: "checklist" });
  const addItemBtn = h("button", { testid: "add-item", type: "submit" }, "Add item");

  const renameForm = h("form", { class: "row" }, titleInput, h("button", { testid: "rename", type: "submit" }, "Rename"));
  renameForm.addEventListener("submit", e => {
    e.preventDefault();
    if (selectedId === null) return;
    const title = titleInput.value.trim();
    if (!title) return;
    doRename(selectedId, title);
  });
  const archiveBtn = h("button", { testid: "archive", type: "button", class: "danger" }, "Archive");
  archiveBtn.addEventListener("click", () => {
    if (selectedId !== null) doArchive(selectedId);
  });
  const itemForm = h("form", { class: "row" }, itemInput, addItemBtn);
  itemForm.addEventListener("submit", e => {
    e.preventDefault();
    if (selectedId === null || !checklist || checklist.cardId !== selectedId || checklist.status !== "ready") return;
    const text = itemInput.value.trim();
    if (!text) return;
    itemInput.value = "";
    doAddItem(selectedId, text);
  });

  const panel = h(
    "div",
    { class: "panel" },
    detailTitle,
    detailWhere,
    renameForm,
    renameErrorEl,
    archiveBtn,
    h("h3", {}, "Checklist"),
    checklistEl,
    itemForm,
    itemErrorEl,
  );
  const emptyDetail = h("p", { class: "muted" }, "select a card");
  const detailEl = h("aside", { testid: "detail", class: "detail", "aria-label": "Card detail" }, emptyDetail);

  const el = h("div", { class: "board-page" }, messagesEl, h("div", { class: "board-layout" }, columnsEl, detailEl));

  function moveButton(dir: string, label: string, enabled: boolean, onClick: () => void): HTMLButtonElement {
    const b = h("button", { testid: dir, type: "button", class: "move", "aria-label": label, title: label, disabled: !enabled }, arrow(dir));
    b.addEventListener("click", onClick);
    return b;
  }
  function arrow(dir: string): string {
    return dir === "left" ? "←" : dir === "right" ? "→" : dir === "up" ? "↑" : "↓";
  }

  function render(): void {
    if (disposed) return;
    const v = view();

    // the selected card may have left the board (archived elsewhere, or its column reloading)
    if (selectedId !== null && !findCard(v, selectedId)) select(null);

    const doingFull = v.doing.length >= WIP_LIMIT;

    for (const c of COLS) {
      const st = cols[c];
      const { head, body } = colEls[c];
      if (st.status === "loading") {
        head.textContent = NAMES[c];
        replaceChildren(body, [h("p", { class: "muted" }, "loading")]);
        continue;
      }
      if (st.status === "error") {
        head.textContent = NAMES[c];
        const retry = h("button", { testid: `retry-${c}`, type: "button" }, "Retry");
        retry.addEventListener("click", () => {
          loadColumn(c);
          render();
        });
        replaceChildren(body, [h("p", { class: "error", role: "alert" }, `error: ${st.error}`), retry]);
        continue;
      }
      const cards = v[c];
      head.textContent = `${NAMES[c]} (${cards.length})`;
      const ci = COLS.indexOf(c);
      const rows = cards.map((card, i) => {
        if (card.id === null) {
          return h("div", { class: "card-row pending" }, h("div", { testid: "card", class: "card" }, `${card.title} (adding…)`));
        }
        const id = card.id;
        const cardEl = h(
          "div",
          { testid: "card", class: "card" + (id === selectedId ? " selected" : ""), tabindex: "0", role: "button", "aria-pressed": id === selectedId ? "true" : "false" },
          `#${id} ${card.title} · ${card.done}/${card.total}`,
        );
        const pick = () => {
          select(id);
          render();
        };
        cardEl.addEventListener("click", pick);
        cardEl.addEventListener("keydown", e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            pick();
          }
        });
        const btns: HTMLElement[] = [];
        if (ci > 0) {
          const to = COLS[ci - 1];
          const ok = cols[to].status === "ready" && !(to === "doing" && doingFull);
          btns.push(moveButton("left", `Move to ${NAMES[to]}`, ok, () => doMove(id, to, view()[to].length)));
        }
        if (ci < COLS.length - 1) {
          const to = COLS[ci + 1];
          const ok = cols[to].status === "ready" && !(to === "doing" && doingFull);
          btns.push(moveButton("right", `Move to ${NAMES[to]}`, ok, () => doMove(id, to, view()[to].length)));
        }
        if (i > 0) btns.push(moveButton("up", "Move up", true, () => doMove(id, c, i - 1)));
        if (i < cards.length - 1) btns.push(moveButton("down", "Move down", true, () => doMove(id, c, i + 1)));
        return h("div", { class: "card-row" }, cardEl, h("div", { class: "moves" }, ...btns));
      });
      replaceChildren(body, rows.length ? rows : [h("p", { class: "muted" }, "no cards")]);
    }

    addErrorEl.textContent = addError;
    addErrorEl.hidden = !addError;
    if (addError) addErrorEl.setAttribute("data-testid", "add-error");
    else addErrorEl.removeAttribute("data-testid");

    replaceChildren(messagesEl, [
      moveError && h("div", { testid: "move-error", class: "error", role: "alert" }, moveError),
      archiveError && h("div", { testid: "archive-error", class: "error", role: "alert" }, archiveError),
    ]);

    renderDetail(v);
  }

  function renderDetail(v: Record<Column, DCard[]>): void {
    const at = selectedId === null ? null : findCard(v, selectedId);
    if (selectedId === null || !at) {
      if (detailEl.firstChild !== emptyDetail || detailEl.childNodes.length !== 1) replaceChildren(detailEl, [emptyDetail]);
      return;
    }
    if (detailEl.firstChild !== panel) replaceChildren(detailEl, [panel]);
    const card = v[at.col][at.index];
    detailTitle.textContent = `#${selectedId} ${card.title}`;
    detailWhere.textContent = `in ${NAMES[at.col]}`;
    renameErrorEl.textContent = renameError;
    renameErrorEl.hidden = !renameError;
    itemErrorEl.textContent = itemError;
    itemErrorEl.hidden = !itemError;

    const cl = checklist;
    addItemBtn.disabled = !cl || cl.status !== "ready";
    if (!cl || cl.status === "loading") {
      replaceChildren(checklistEl, [h("p", { class: "muted" }, "loading checklist")]);
      return;
    }
    if (cl.status === "error") {
      replaceChildren(checklistEl, [h("p", { class: "error", role: "alert" }, `checklist error: ${cl.error}`)]);
      return;
    }
    const items = itemsView();
    const done = items.filter(i => i.done).length;
    const cardId = cl.cardId;
    const rows = items.map(it => {
      const text = `${it.done ? "[x]" : "[ ]"} ${it.text}${it.id === null ? " (adding…)" : ""}`;
      const itemEl = h("span", { testid: "item", class: "item" + (it.done ? " done" : "") }, text);
      if (it.id === null) return h("li", { class: "item-row pending" }, itemEl);
      const itemId = it.id;
      const next = !it.done;
      const b = h("button", { testid: "toggle", type: "button", "aria-label": `Mark ${it.text} ${next ? "done" : "not done"}` }, next ? "Check" : "Uncheck");
      b.addEventListener("click", () => doToggle(cardId, itemId, next));
      return h("li", { class: "item-row" }, itemEl, b);
    });
    replaceChildren(checklistEl, [
      rows.length ? h("ul", { class: "items" }, ...rows) : h("p", { class: "muted" }, "no items"),
      h("div", { testid: "progress", class: "progress" }, `${done}/${items.length} done`),
    ]);
  }

  for (const c of COLS) loadColumn(c);
  render();

  return {
    el,
    dispose() {
      disposed = true;
    },
  };
}
