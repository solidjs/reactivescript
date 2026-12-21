import * as api from "./api.js";
import type { Card, Column, Item } from "./api.js";
import { errorMessage, fill, h, input } from "./dom.js";

const COLS: Column[] = ["todo", "doing", "done"];
const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type Status = "loading" | "error" | "ready";

/** Server data for one part of the page, with the moment its request was sent. */
interface Segment<T> {
  status: Status;
  data: T;
  error: string;
  /** clock value when the request that produced (or will produce) `data` was sent */
  issuedAt: number;
  /** request counter: only the latest request's answer is used */
  req: number;
}

interface ChecklistSegment extends Segment<Item[]> { cardId: number }

/**
 * A write the user made. Pending writes are shown on top of the server data until the server answers; accepted ones
 * stay on top of data fetched before they were accepted (re-applying them is idempotent), declined ones are dropped.
 */
type Op = { n: number; confirmedAt: number | null } & (
  | { kind: "move"; id: number; to: Column; index: number }
  | { kind: "rename"; id: number; title: string }
  | { kind: "archive"; id: number }
  | { kind: "add"; title: string; id: number | null }
  | { kind: "toggle"; cardId: number; itemId: number; from: boolean; done: boolean }
  | { kind: "addItem"; cardId: number; text: string; item: Item | null }
);

interface ViewCard { id: number | null; key: string; title: string; done: number; total: number }
interface ViewItem { id: number | null; key: string; text: string; done: boolean }
interface ViewColumn { status: Status; error: string; cards: ViewCard[] }
interface ViewChecklist { cardId: number; status: Status; error: string; items: ViewItem[] }
interface View { cols: Record<Column, ViewColumn>; checklist: ViewChecklist | null }

export interface Page { el: HTMLElement; dispose(): void }

export function createBoardPage(): Page {
  let alive = true;
  let clock = 0;
  const tick = () => ++clock;
  let opSeq = 0;

  const cols = {} as Record<Column, Segment<Card[]>>;
  for (const c of COLS) cols[c] = { status: "loading", data: [], error: "", issuedAt: 0, req: 0 };
  let checklist: ChecklistSegment | null = null;
  let ops: Op[] = [];
  let selectedId: number | null = null;

  let moveError = "";
  let addError = "";
  let archiveError = "";
  let renameError = "";
  let itemError = "";

  // ---- view: server data with the user's writes on top ----

  const accepted = (op: Op, issuedAt: number) => op.confirmedAt !== null && op.confirmedAt < issuedAt;

  function view(): View {
    const vc = {} as Record<Column, ViewColumn>;
    for (const c of COLS) {
      const s = cols[c];
      vc[c] = {
        status: s.status,
        error: s.error,
        cards: s.status === "ready" ? s.data.map(x => ({ id: x.id, key: `c${x.id}`, title: x.title, done: x.done, total: x.total })) : [],
      };
    }
    let vl: ViewChecklist | null = null;
    if (checklist) {
      vl = {
        cardId: checklist.cardId,
        status: checklist.status,
        error: checklist.error,
        items: checklist.status === "ready" ? checklist.data.map(x => ({ id: x.id, key: `i${x.id}`, text: x.text, done: x.done })) : [],
      };
    }
    const ready = (c: Column) => vc[c].status === "ready";
    const find = (id: number): { c: Column; idx: number } | null => {
      for (const c of COLS) {
        const idx = vc[c].cards.findIndex(x => x.id === id);
        if (idx >= 0) return { c, idx };
      }
      return null;
    };
    const listFor = (op: Op, cardId: number) =>
      vl && checklist && vl.cardId === cardId && vl.status === "ready" && !accepted(op, checklist.issuedAt) ? vl : null;

    for (const op of ops) {
      switch (op.kind) {
        case "move": {
          const at = find(op.id);
          if (!at || !ready(op.to)) break;
          if (accepted(op, cols[at.c].issuedAt) && accepted(op, cols[op.to].issuedAt)) break;
          const [card] = vc[at.c].cards.splice(at.idx, 1);
          const list = vc[op.to].cards;
          list.splice(Math.max(0, Math.min(op.index, list.length)), 0, card);
          break;
        }
        case "rename": {
          const at = find(op.id);
          if (at && !accepted(op, cols[at.c].issuedAt)) vc[at.c].cards[at.idx].title = op.title;
          break;
        }
        case "archive": {
          const at = find(op.id);
          if (at && !accepted(op, cols[at.c].issuedAt)) vc[at.c].cards.splice(at.idx, 1);
          break;
        }
        case "add": {
          if (!ready("todo")) break;
          if (op.id === null) vc.todo.cards.push({ id: null, key: `t${op.n}`, title: op.title, done: 0, total: 0 });
          else if (!find(op.id) && !accepted(op, cols.todo.issuedAt))
            vc.todo.cards.push({ id: op.id, key: `c${op.id}`, title: op.title, done: 0, total: 0 });
          break;
        }
        case "toggle": {
          const l = listFor(op, op.cardId);
          const item = l?.items.find(x => x.id === op.itemId);
          if (item) item.done = op.done;
          const at = find(op.cardId);
          if (at && !accepted(op, cols[at.c].issuedAt)) vc[at.c].cards[at.idx].done += Number(op.done) - Number(op.from);
          break;
        }
        case "addItem": {
          const l = listFor(op, op.cardId);
          if (l) {
            if (!op.item) l.items.push({ id: null, key: `t${op.n}`, text: op.text, done: false });
            else if (!l.items.some(x => x.id === op.item!.id)) l.items.push({ id: op.item.id, key: `i${op.item.id}`, text: op.item.text, done: op.item.done });
          }
          const at = find(op.cardId);
          if (at && !accepted(op, cols[at.c].issuedAt)) {
            const card = vc[at.c].cards[at.idx];
            card.total += 1;
            if (op.item?.done) card.done += 1;
          }
          break;
        }
      }
    }
    return { cols: vc, checklist: vl };
  }

  // ---- loading ----

  function loadColumn(c: Column): void {
    const s = cols[c];
    const req = ++s.req;
    s.status = "loading";
    s.error = "";
    s.issuedAt = tick();
    api.fetchCards(c).then(
      cards => {
        if (!alive || s.req !== req) return;
        s.status = "ready";
        s.data = cards;
        render();
      },
      e => {
        if (!alive || s.req !== req) return;
        s.status = "error";
        s.error = errorMessage(e);
        render();
      },
    );
  }

  let checklistReq = 0;
  function loadChecklist(cardId: number): void {
    const req = ++checklistReq;
    const seg: ChecklistSegment = { cardId, status: "loading", data: [], error: "", issuedAt: tick(), req };
    checklist = seg;
    api.fetchChecklist(cardId).then(
      items => {
        if (!alive || checklist !== seg) return;
        seg.status = "ready";
        seg.data = items;
        render();
      },
      e => {
        if (!alive || checklist !== seg) return;
        seg.status = "error";
        seg.error = errorMessage(e);
        render();
      },
    );
  }

  // ---- writes ----

  function start<T>(op: Op, call: () => Promise<T>, onOk: (res: T) => void, onFail: (message: string) => void): void {
    ops.push(op);
    render();
    let promise: Promise<T>;
    try { promise = call(); } catch (e) { promise = Promise.reject(e); }
    promise.then(
      res => {
        if (!alive) return;
        try { onOk(res); } catch { /* keep the intended value */ }
        op.confirmedAt = tick();
        render();
      },
      e => {
        if (!alive) return;
        ops = ops.filter(o => o !== op);
        onFail(errorMessage(e));
        render();
      },
    );
  }

  function move(id: number, to: Column, index: number): void {
    moveError = "";
    const op: Op = { n: ++opSeq, confirmedAt: null, kind: "move", id, to, index };
    start(op, () => api.moveCard(id, to, index), () => {}, m => { moveError = `move error: ${m}`; });
  }

  function addCard(): void {
    const title = newCard.value.trim();
    if (!title) return;
    addError = "";
    newCard.value = "";
    const op = { n: ++opSeq, confirmedAt: null, kind: "add", title, id: null } as Op & { kind: "add" };
    start(op, () => api.addCard("todo", title), res => {
      op.id = res.id;
      if (typeof res.title === "string") op.title = res.title;
    }, m => { addError = `add error: ${m}`; });
  }

  function rename(): void {
    const id = selectedId;
    const title = titleInput.value.trim();
    if (id === null || !title) return;
    renameError = "";
    const op = { n: ++opSeq, confirmedAt: null, kind: "rename", id, title } as Op & { kind: "rename" };
    start(op, () => api.renameCard(id, title), res => {
      if (typeof res.title === "string") op.title = res.title;
    }, m => { if (selectedId === id) renameError = `rename error: ${m}`; });
  }

  function archive(): void {
    const id = selectedId;
    if (id === null) return;
    archiveError = "";
    select(null);
    const op: Op = { n: ++opSeq, confirmedAt: null, kind: "archive", id };
    start(op, () => api.archiveCard(id), () => {}, m => { archiveError = `archive error: ${m}`; });
  }

  function toggle(cardId: number, itemId: number, from: boolean): void {
    itemError = "";
    const op = { n: ++opSeq, confirmedAt: null, kind: "toggle", cardId, itemId, from, done: !from } as Op & { kind: "toggle" };
    start(op, () => api.toggleItem(cardId, itemId, !from), () => {}, m => {
      // a later toggle of the same item started from this one's result; it now starts from where this one did
      const next = ops.find(o => o.n > op.n && o.kind === "toggle" && o.cardId === cardId && o.itemId === itemId);
      if (next && next.kind === "toggle") next.from = op.from;
      if (selectedId === cardId) itemError = `item error: ${m}`;
    });
  }

  function addItem(): void {
    const cardId = selectedId;
    const text = itemInput.value.trim();
    if (cardId === null || !text) return;
    itemError = "";
    itemInput.value = "";
    const op = { n: ++opSeq, confirmedAt: null, kind: "addItem", cardId, text, item: null } as Op & { kind: "addItem" };
    start(op, () => api.addItem(cardId, text), res => {
      op.item = { id: res.id, text: typeof res.text === "string" ? res.text : text, done: !!res.done };
    }, m => { if (selectedId === cardId) itemError = `item error: ${m}`; });
  }

  function select(id: number | null): void {
    if (id === selectedId) return;
    selectedId = id;
    renameError = "";
    itemError = "";
    titleInput.value = "";
    itemInput.value = "";
    checklist = null;
    if (id !== null) loadChecklist(id);
    render();
  }

  // ---- DOM ----

  const el = h("div", { cls: "board-page" });
  const boardErrors = h("div", { cls: "errors" });
  const colEls = {} as Record<Column, { head: HTMLElement; body: HTMLElement }>;
  const newCard = input("new-card", "New card title", addCard);
  const addErrorSlot = h("div");
  const columnsEl = h("div", { cls: "columns" });
  for (const c of COLS) {
    const head = h("h2", { testid: `head-${c}`, cls: "col-head", text: NAMES[c] });
    const body = h("div", { cls: "col-body" });
    const section = h("section", { testid: `col-${c}`, cls: "column" }, head, body);
    if (c === "todo") {
      section.append(h("div", { cls: "add-row" }, newCard, h("button", { testid: "add-card", text: "Add", onClick: addCard })), addErrorSlot);
    }
    colEls[c] = { head, body };
    columnsEl.append(section);
  }

  const titleInput = input("title-input", "New title", rename);
  const itemInput = input("item-input", "New item", addItem);
  const detailHead = h("div", { cls: "detail-title" });
  const detailWhere = h("div", { cls: "detail-where" });
  const detailErrors = h("div", { cls: "errors" });
  const checklistEl = h("div", { testid: "checklist", cls: "checklist" });
  const addItemBtn = h("button", { testid: "add-item", text: "Add item", onClick: addItem });
  const selectedPart = h("div", {},
    detailHead,
    detailWhere,
    h("div", { cls: "row" }, titleInput, h("button", { testid: "rename", text: "Rename", onClick: rename })),
    h("div", { cls: "row" }, h("button", { testid: "archive", cls: "danger", text: "Archive", onClick: archive })),
    detailErrors,
    checklistEl,
    h("div", { cls: "row" }, itemInput, addItemBtn),
  );
  const emptyPart = h("p", { cls: "muted", text: "select a card" });
  const detailEl = h("aside", { testid: "detail", cls: "detail" });

  el.append(boardErrors, h("div", { cls: "board-layout" }, columnsEl, detailEl));

  function errorEl(testid: string | undefined, text: string): HTMLElement | null {
    return text ? h("div", { testid, cls: "error", text, label: undefined }) : null;
  }

  function moveButtons(card: ViewCard & { id: number }, c: Column, idx: number, v: View): HTMLElement[] {
    const ci = COLS.indexOf(c);
    const n = v.cols[c].cards.length;
    const doingFull = v.cols.doing.cards.length >= WIP_LIMIT;
    const btns: HTMLElement[] = [];
    const side = (dir: "left" | "right", to: Column | undefined, arrow: string) => {
      if (!to) return;
      const ok = v.cols[to].status === "ready" && !(to === "doing" && doingFull);
      btns.push(h("button", {
        testid: dir, cls: "mv", text: arrow, label: `Move ${dir}`, disabled: !ok,
        onClick: () => move(card.id, to, v.cols[to].cards.length),
      }));
    };
    side("left", ci > 0 ? COLS[ci - 1] : undefined, "←");
    side("right", ci < COLS.length - 1 ? COLS[ci + 1] : undefined, "→");
    if (idx > 0) btns.push(h("button", { testid: "up", cls: "mv", text: "↑", label: "Move up", onClick: () => move(card.id, c, idx - 1) }));
    if (idx < n - 1) btns.push(h("button", { testid: "down", cls: "mv", text: "↓", label: "Move down", onClick: () => move(card.id, c, idx + 1) }));
    return btns;
  }

  function render(): void {
    if (!alive) return;
    const v = view();

    fill(boardErrors, errorEl("move-error", moveError), errorEl("archive-error", archiveError));
    fill(addErrorSlot, errorEl("add-error", addError));

    for (const c of COLS) {
      const col = v.cols[c];
      const { head, body } = colEls[c];
      head.textContent = col.status === "ready" ? `${NAMES[c]} (${col.cards.length})` : NAMES[c];
      if (col.status === "loading") fill(body, h("p", { cls: "muted", text: "loading" }));
      else if (col.status === "error") {
        fill(body, h("p", { cls: "error", text: `error: ${col.error}` }), h("button", { testid: `retry-${c}`, text: "Retry", onClick: () => { loadColumn(c); render(); } }));
      } else {
        const list = h("ul", { cls: "cards" });
        col.cards.forEach((card, idx) => {
          const li = h("li", { cls: "card-row" });
          if (card.id === null) {
            li.append(h("div", { testid: "card", cls: "card pending", text: `${card.title} (adding…)` }));
          } else {
            const id = card.id;
            const cardEl = h("div", {
              testid: "card", cls: `card${id === selectedId ? " selected" : ""}`,
              text: `#${id} ${card.title} · ${card.done}/${card.total}`, onClick: () => select(id),
            });
            cardEl.tabIndex = 0;
            cardEl.setAttribute("role", "button");
            cardEl.addEventListener("keydown", ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); select(id); } });
            li.append(cardEl, h("div", { cls: "moves" }, ...moveButtons({ ...card, id }, c, idx, v)));
          }
          list.append(li);
        });
        fill(body, list);
      }
    }

    // detail
    let found: { c: Column; card: ViewCard } | null = null;
    if (selectedId !== null) {
      for (const c of COLS) {
        const card = v.cols[c].cards.find(x => x.id === selectedId);
        if (card) { found = { c, card }; break; }
      }
    }
    if (!found || selectedId === null) {
      fill(detailEl, emptyPart);
      return;
    }
    if (selectedPart.parentNode !== detailEl) fill(detailEl, selectedPart);
    detailHead.textContent = `#${selectedId} ${found.card.title}`;
    detailWhere.textContent = `in ${NAMES[found.c]}`;
    fill(detailErrors, errorEl(undefined, renameError), errorEl(undefined, itemError));

    const cl = v.checklist && v.checklist.cardId === selectedId ? v.checklist : null;
    addItemBtn.disabled = !cl || cl.status !== "ready";
    if (!cl || cl.status === "loading") fill(checklistEl, h("p", { cls: "muted", text: "loading checklist" }));
    else if (cl.status === "error") fill(checklistEl, h("p", { cls: "error", text: `checklist error: ${cl.error}` }));
    else {
      const list = h("ul", { cls: "items" });
      for (const item of cl.items) {
        const li = h("li", { cls: "item-row" });
        if (item.id === null) li.append(h("span", { testid: "item", cls: "pending", text: `[ ] ${item.text} (adding…)` }));
        else {
          const itemId = item.id, done = item.done;
          li.append(
            h("span", { testid: "item", text: `${done ? "[x]" : "[ ]"} ${item.text}` }),
            h("button", { testid: "toggle", cls: "mv", text: done ? "Undo" : "Done", onClick: () => toggle(cl.cardId, itemId, done) }),
          );
        }
        list.append(li);
      }
      const doneCount = cl.items.filter(x => x.done).length;
      fill(checklistEl, list, h("div", { testid: "progress", cls: "progress", text: `${doneCount}/${cl.items.length} done` }));
    }
  }

  for (const c of COLS) loadColumn(c);
  render();

  return { el, dispose() { alive = false; } };
}
