// The board page: three columns, optimistic writes layered over what the server last said, and the detail panel.
//
// Model: `cols[c].cards` (and a session's `items`) hold what the server last told us. Every write in flight is an
// op in `ops` (and `session.ops`); the screen is always "server state + ops in flight, in order". An accepted write
// folds its op into the server state; a declined one just drops its op, so the screen goes back without disturbing
// any other write that is still out. Once no write is out, the resources the writes touched are fetched again in the
// background, so the page picks up what other people changed on the shared board.

import * as api from "./api.js";
import type { Card, Column, Item } from "./api.js";
import { btn, call, el, errMsg, fill, input, keepFocus } from "./dom";

const COLS: readonly Column[] = ["todo", "doing", "done"];
const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type Status = "loading" | "error" | "ok";
type ColState = { status: Status; error: string; cards: Card[]; req: number };

type BoardOp =
  | { kind: "move"; seq: number; cardId: number; to: Column; index: number }
  | { kind: "rename"; seq: number; cardId: number; title: string }
  | { kind: "archive"; seq: number; cardId: number }
  | { kind: "add"; seq: number; title: string }
  | { kind: "toggle"; seq: number; cardId: number; itemId: number; done: boolean; baseDone: boolean }
  | { kind: "addItem"; seq: number; cardId: number };

type ItemOp = { kind: "toggle"; seq: number; itemId: number; done: boolean } | { kind: "add"; seq: number; text: string };

type ViewCard = { key: string; id: number | null; title: string; done: number; total: number };
type ViewItem = { key: string; id: number | null; text: string; done: boolean };
type View = Record<Column, ViewCard[]>;

interface Session {
  cardId: number;
  status: Status;
  error: string;
  items: Item[];
  ops: ItemOp[];
  req: number;
  root: HTMLElement;
  header: HTMLElement;
  where: HTMLElement;
  titleInput: HTMLInputElement;
  checklist: HTMLElement;
  progress: HTMLElement;
  itemInput: HTMLInputElement;
  addItemBtn: HTMLButtonElement;
}

export function mountBoard(host: HTMLElement): { dispose(): void } {
  let disposed = false;
  const cols: Record<Column, ColState> = {
    todo: { status: "loading", error: "", cards: [], req: 0 },
    doing: { status: "loading", error: "", cards: [], req: 0 },
    done: { status: "loading", error: "", cards: [], req: 0 },
  };
  let ops: BoardOp[] = [];
  let writeSeq = 0;
  let outstanding = 0;
  const dirty = new Set<string>();
  const lastAccepted = new Map<string, number>();   // per target ("move:7", "rename:7", "item:7:21"): newest accepted write

  let moveError = "", addError = "", archiveError = "", renameError = "", itemError = "";
  let selectedId: number | null = null;
  let session: Session | null = null;

  // ---------- static layout ----------
  const errorsBar = el("div", { class: "errors", "aria-live": "polite" });
  const board = el("div", { class: "board" });
  const colEls = {} as Record<Column, { head: HTMLElement; body: HTMLElement; addErr: HTMLElement }>;
  const newCard = input("new-card", "New card title", "New card title", () => onAddCard());
  const addCardBtn = btn("add-card", "Add card", () => onAddCard());
  for (const c of COLS) {
    const head = el("h2", { testid: `head-${c}` }, NAMES[c]);
    const body = el("div", { class: "cards" });
    const addErr = el("div", { "aria-live": "polite" });
    const section = el("section", { testid: `col-${c}`, class: "col", "aria-label": NAMES[c] }, head, body);
    if (c === "todo") section.append(el("div", { class: "add-row" }, newCard, addCardBtn), addErr);
    colEls[c] = { head, body, addErr };
    board.append(section);
  }
  const detail = el("aside", { testid: "detail", class: "detail", "aria-label": "Card detail" });
  const detailErrors = el("div", { "aria-live": "polite" });
  const emptyDetail = el("p", { class: "muted" }, "select a card");
  host.append(errorsBar, el("div", { class: "board-layout" }, board, detail));

  // ---------- writes and re-asks ----------
  function startWrite(): number { writeSeq++; outstanding++; return writeSeq; }
  function endWrite(keys: string[]): void {
    outstanding--;
    for (const k of keys) dirty.add(k);
    if (outstanding === 0) flush();
  }
  function flush(): void {
    if (disposed) return;
    const keys = [...dirty];
    dirty.clear();
    for (const k of keys) {
      if (k.startsWith("col:")) {
        const c = k.slice(4) as Column;
        if (cols[c].status === "ok") loadColumn(c, true);
      } else if (k.startsWith("checklist:")) {
        const id = Number(k.slice(10));
        if (session && session.cardId === id && session.status === "ok") loadChecklist(session, true);
      }
    }
  }
  function dropOp(seq: number): BoardOp | undefined {
    const i = ops.findIndex(o => o.seq === seq);
    return i >= 0 ? ops.splice(i, 1)[0] : undefined;
  }
  /** true when this accepted write is newer than every accepted write to the same target (and records it) */
  function newest(target: string, seq: number): boolean {
    if ((lastAccepted.get(target) ?? -1) > seq) return false;
    lastAccepted.set(target, seq);
    return true;
  }

  // ---------- loading ----------
  function loadColumn(c: Column, background: boolean): void {
    const st = cols[c];
    const req = ++st.req;
    const asked = writeSeq;
    if (!background) { st.status = "loading"; st.error = ""; st.cards = []; render(); }
    call(() => api.fetchCards(c)).then(
      cards => {
        if (disposed || req !== st.req) return;
        if (st.status === "ok" && (asked !== writeSeq || outstanding > 0)) {
          // a write started since this was asked: the answer may or may not include it, so ask again once writes settle
          dirty.add(`col:${c}`);
          if (outstanding === 0) flush();
          return;
        }
        st.status = "ok"; st.error = ""; st.cards = Array.isArray(cards) ? cards : [];
        if (asked !== writeSeq) { dirty.add(`col:${c}`); if (outstanding === 0) flush(); }
        render();
      },
      err => {
        if (disposed || req !== st.req) return;
        if (st.status === "ok") return;   // a background refresh failed: keep what we show
        st.status = "error"; st.error = errMsg(err); st.cards = [];
        render();
      },
    );
  }

  function loadChecklist(s: Session, background: boolean): void {
    const req = ++s.req;
    const asked = writeSeq;
    if (!background) { s.status = "loading"; s.error = ""; s.items = []; render(); }
    call(() => api.fetchChecklist(s.cardId)).then(
      items => {
        if (disposed || s !== session || req !== s.req) return;
        if (s.status === "ok" && (asked !== writeSeq || outstanding > 0)) {
          dirty.add(`checklist:${s.cardId}`);
          if (outstanding === 0) flush();
          return;
        }
        s.status = "ok"; s.error = ""; s.items = Array.isArray(items) ? items : [];
        render();
      },
      err => {
        if (disposed || s !== session || req !== s.req) return;
        if (s.status === "ok") return;
        s.status = "error"; s.error = errMsg(err);
        render();
      },
    );
  }

  // ---------- the screen as state + ops ----------
  function place<T extends { id: number | null }>(lists: Record<Column, T[]>, cardId: number, to: Column, index: number): void {
    let card: T | undefined;
    for (const c of COLS) {
      const i = lists[c].findIndex(x => x.id === cardId);
      if (i >= 0) { card = lists[c].splice(i, 1)[0]; break; }
    }
    if (!card) return;
    const list = lists[to];
    list.splice(Math.max(0, Math.min(index, list.length)), 0, card);
  }
  function findIn<T extends { id: number | null }>(lists: Record<Column, T[]>, id: number): { col: Column; index: number; card: T } | null {
    for (const c of COLS) {
      const i = lists[c].findIndex(x => x.id === id);
      if (i >= 0) return { col: c, index: i, card: lists[c][i] };
    }
    return null;
  }
  function baseLists(): Record<Column, Card[]> {
    return { todo: cols.todo.cards, doing: cols.doing.cards, done: cols.done.cards };
  }

  function computeView(): View {
    const lists: View = { todo: [], doing: [], done: [] };
    for (const c of COLS) lists[c] = cols[c].cards.map(k => ({ key: `c${k.id}`, id: k.id, title: k.title, done: k.done, total: k.total }));
    const temps: ViewCard[] = [];
    const toggles = new Map<string, { cardId: number; base: boolean; last: boolean }>();
    const addedItems: number[] = [];
    for (const op of ops) {
      switch (op.kind) {
        case "move": place(lists, op.cardId, op.to, op.index); break;
        case "rename": { const f = findIn(lists, op.cardId); if (f) f.card.title = op.title; break; }
        case "archive": { const f = findIn(lists, op.cardId); if (f) lists[f.col].splice(f.index, 1); break; }
        case "add": temps.push({ key: `t${op.seq}`, id: null, title: op.title, done: 0, total: 0 }); break;
        case "toggle": {
          const k = `${op.cardId}:${op.itemId}`;
          const t = toggles.get(k);
          if (t) t.last = op.done; else toggles.set(k, { cardId: op.cardId, base: op.baseDone, last: op.done });
          break;
        }
        case "addItem": addedItems.push(op.cardId); break;
      }
    }
    for (const t of toggles.values()) {
      const f = findIn(lists, t.cardId);
      if (f) f.card.done = Math.max(0, f.card.done + Number(t.last) - Number(t.base));
    }
    for (const id of addedItems) { const f = findIn(lists, id); if (f) f.card.total++; }
    lists.todo.push(...temps);
    return lists;
  }

  function checklistView(s: Session): ViewItem[] {
    const items: ViewItem[] = s.items.map(i => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done }));
    const adding: ViewItem[] = [];
    for (const op of s.ops) {
      if (op.kind === "toggle") { const it = items.find(i => i.id === op.itemId); if (it) it.done = op.done; }
      else adding.push({ key: `n${op.seq}`, id: null, text: op.text, done: false });
    }
    return [...items, ...adding];
  }

  const realCount = (view: View, c: Column) => view[c].filter(k => k.id !== null).length;

  // ---------- actions ----------
  function onMove(cardId: number, dir: "left" | "right" | "up" | "down"): void {
    if (disposed) return;
    const view = computeView();
    const f = findIn(view, cardId);
    if (!f) return;
    const from = f.col;
    let to = from;
    let index: number;
    if (dir === "left" || dir === "right") {
      const ci = COLS.indexOf(from) + (dir === "left" ? -1 : 1);
      if (ci < 0 || ci >= COLS.length) return;
      to = COLS[ci];
      if (cols[to].status !== "ok") return;
      if (to === "doing" && realCount(view, "doing") >= WIP_LIMIT) return;
      index = realCount(view, to);
    } else {
      index = f.index + (dir === "up" ? -1 : 1);
      if (index < 0 || index >= realCount(view, from)) return;
    }
    moveError = "";
    const seq = startWrite();
    ops.push({ kind: "move", seq, cardId, to, index });
    render();
    const keys = [`col:${from}`, `col:${to}`];
    call(() => api.moveCard(cardId, to, index)).then(
      res => {
        if (disposed) return;
        dropOp(seq);
        if (newest(`move:${cardId}`, seq)) {
          const col = res && COLS.includes(res.column as Column) ? (res.column as Column) : to;
          const at = res && Number.isInteger(res.index) ? res.index : index;
          place(baseLists(), cardId, col, at);
        }
        render();
        endWrite(keys);
      },
      err => {
        if (disposed) return;
        dropOp(seq);
        moveError = `move error: ${errMsg(err)}`;
        render();
        endWrite(keys);
      },
    );
  }

  function onAddCard(): void {
    if (disposed) return;
    const title = newCard.value.trim();
    if (!title || cols.todo.status !== "ok") return;
    newCard.value = "";
    addError = "";
    const seq = startWrite();
    ops.push({ kind: "add", seq, title });
    render();
    call(() => api.addCard("todo", title)).then(
      res => {
        if (disposed) return;
        dropOp(seq);
        if (res && typeof res.id === "number" && !findIn(baseLists(), res.id)) {
          cols.todo.cards.push({ id: res.id, title: typeof res.title === "string" ? res.title : title, done: 0, total: 0 });
        }
        render();
        endWrite(["col:todo"]);
      },
      err => {
        if (disposed) return;
        dropOp(seq);
        addError = `add error: ${errMsg(err)}`;
        render();
        endWrite(["col:todo"]);
      },
    );
  }

  function onRename(s: Session): void {
    if (disposed || s !== session) return;
    const title = s.titleInput.value.trim();
    if (!title) return;
    const cardId = s.cardId;
    const where = findIn(computeView(), cardId);
    if (!where) return;
    renameError = "";
    const seq = startWrite();
    ops.push({ kind: "rename", seq, cardId, title });
    render();
    const keys = [`col:${where.col}`];
    call(() => api.renameCard(cardId, title)).then(
      res => {
        if (disposed) return;
        dropOp(seq);
        if (newest(`rename:${cardId}`, seq)) {
          const f = findIn(baseLists(), cardId);
          if (f) f.card.title = res && typeof res.title === "string" ? res.title : title;
        }
        render();
        endWrite(keys);
      },
      err => {
        if (disposed) return;
        dropOp(seq);
        renameError = `rename error: ${errMsg(err)}`;
        render();
        endWrite(keys);
      },
    );
  }

  function onArchive(s: Session): void {
    if (disposed || s !== session) return;
    const cardId = s.cardId;
    const where = findIn(computeView(), cardId);
    if (!where) return;
    archiveError = "";
    select(null);
    const seq = startWrite();
    ops.push({ kind: "archive", seq, cardId });
    render();
    const keys = [`col:${where.col}`];
    call(() => api.archiveCard(cardId)).then(
      () => {
        if (disposed) return;
        dropOp(seq);
        const f = findIn(baseLists(), cardId);
        if (f) cols[f.col].cards.splice(f.index, 1);
        render();
        endWrite(keys);
      },
      err => {
        if (disposed) return;
        dropOp(seq);
        archiveError = `archive error: ${errMsg(err)}`;
        render();
        endWrite(keys);
      },
    );
  }

  function checklistKeys(cardId: number): string[] {
    const f = findIn(computeView(), cardId);
    return f ? [`col:${f.col}`, `checklist:${cardId}`] : [`checklist:${cardId}`];
  }

  function onToggle(s: Session, itemId: number): void {
    if (disposed || s !== session || s.status !== "ok") return;
    const shown = checklistView(s).find(i => i.id === itemId);
    const base = s.items.find(i => i.id === itemId);
    if (!shown || !base) return;
    const done = !shown.done;
    const cardId = s.cardId;
    itemError = "";
    const seq = startWrite();
    s.ops.push({ kind: "toggle", seq, itemId, done });
    ops.push({ kind: "toggle", seq, cardId, itemId, done, baseDone: base.done });
    render();
    const drop = () => { dropOp(seq); s.ops = s.ops.filter(o => o.seq !== seq); };
    call(() => api.toggleItem(cardId, itemId, done)).then(
      res => {
        if (disposed) return;
        const op = dropOp(seq);
        s.ops = s.ops.filter(o => o.seq !== seq);
        if (newest(`item:${cardId}:${itemId}`, seq) && op && op.kind === "toggle") {
          const v = res && typeof res.done === "boolean" ? res.done : done;
          const item = s.items.find(i => i.id === itemId);
          if (item) item.done = v;
          const f = findIn(baseLists(), cardId);
          if (f) f.card.done = Math.max(0, f.card.done + Number(v) - Number(op.baseDone));
          for (const o of ops) if (o.kind === "toggle" && o.cardId === cardId && o.itemId === itemId) o.baseDone = v;
        }
        render();
        endWrite(checklistKeys(cardId));
      },
      err => {
        if (disposed) return;
        drop();
        itemError = `item error: ${errMsg(err)}`;
        render();
        endWrite(checklistKeys(cardId));
      },
    );
  }

  function onAddItem(s: Session): void {
    if (disposed || s !== session || s.status !== "ok") return;
    const text = s.itemInput.value.trim();
    if (!text) return;
    const cardId = s.cardId;
    s.itemInput.value = "";
    itemError = "";
    const seq = startWrite();
    s.ops.push({ kind: "add", seq, text });
    ops.push({ kind: "addItem", seq, cardId });
    render();
    call(() => api.addItem(cardId, text)).then(
      item => {
        if (disposed) return;
        dropOp(seq);
        s.ops = s.ops.filter(o => o.seq !== seq);
        const added: Item = item && typeof item.id === "number"
          ? { id: item.id, text: typeof item.text === "string" ? item.text : text, done: !!item.done }
          : { id: -seq, text, done: false };
        if (!s.items.some(i => i.id === added.id)) s.items.push(added);
        const f = findIn(baseLists(), cardId);
        if (f) { f.card.total++; if (added.done) f.card.done++; }
        render();
        endWrite(checklistKeys(cardId));
      },
      err => {
        if (disposed) return;
        dropOp(seq);
        s.ops = s.ops.filter(o => o.seq !== seq);
        itemError = `item error: ${errMsg(err)}`;
        render();
        endWrite(checklistKeys(cardId));
      },
    );
  }

  // ---------- selection ----------
  function select(id: number | null): void {
    if (id === selectedId) return;
    selectedId = id;
    renameError = "";
    itemError = "";
    session = null;
    if (id === null) { fill(detail, emptyDetail, detailErrors); return; }

    const header = el("h2", { class: "detail-title" });
    const where = el("p", { class: "muted" });
    const titleInput = input("title-input", "New title", "New title", () => s && onRename(s));
    const checklist = el("div", { testid: "checklist", class: "checklist" });
    const progress = el("p", { testid: "progress" });
    const itemInput = input("item-input", "New item", "New checklist item", () => s && onAddItem(s));
    const addItemBtn = btn("add-item", "Add item", () => s && onAddItem(s));
    const root = el("div", {},
      header, where,
      el("div", { class: "add-row" }, titleInput, btn("rename", "Rename", () => s && onRename(s))),
      el("div", { class: "add-row" }, btn("archive", "Archive", () => s && onArchive(s))),
      el("h3", {}, "Checklist"),
      checklist, progress,
      el("div", { class: "add-row" }, itemInput, addItemBtn),
    );
    const s: Session = { cardId: id, status: "loading", error: "", items: [], ops: [], req: 0, root, header, where, titleInput, checklist, progress, itemInput, addItemBtn };
    session = s;
    fill(detail, root, detailErrors);
    loadChecklist(s, false);
  }

  // ---------- rendering ----------
  function errorLine(testid: string, text: string): HTMLElement {
    return el("p", { testid, class: "error", role: "alert" }, text);
  }

  function render(): void {
    if (disposed) return;
    const view = computeView();
    // a selected card that is gone from the board (someone else took it off) is no longer selected
    if (selectedId !== null && !findIn(view, selectedId) && COLS.every(c => cols[c].status === "ok")) select(null);
    keepFocus(host, () => {
      const errs: HTMLElement[] = [];
      if (moveError) errs.push(errorLine("move-error", moveError));
      if (archiveError) errs.push(errorLine("archive-error", archiveError));
      fill(errorsBar, ...errs);

      const doingFull = cols.doing.status !== "ok" || realCount(view, "doing") >= WIP_LIMIT;
      for (const c of COLS) {
        const st = cols[c];
        const { head, body, addErr } = colEls[c];
        head.textContent = st.status === "ok" ? `${NAMES[c]} (${view[c].length})` : NAMES[c];
        if (st.status === "loading") fill(body, el("p", { class: "muted" }, "loading"));
        else if (st.status === "error") {
          fill(body, el("p", { class: "error", role: "alert" }, `error: ${st.error}`),
            btn(`retry-${c}`, "Retry", () => loadColumn(c, false), { fk: `retry-${c}` }));
        } else {
          const n = realCount(view, c);
          fill(body, ...view[c].map((k, i) => cardRow(k, c, i, n, doingFull)));
        }
        if (c === "todo") {
          addCardBtn.disabled = st.status !== "ok";
          fill(addErr, ...(addError ? [errorLine("add-error", addError)] : []));
        }
      }
      renderDetail(view);
    });
  }

  function cardRow(k: ViewCard, c: Column, i: number, n: number, doingFull: boolean): HTMLElement {
    const row = el("div", { class: "card-row" });
    if (k.id === null) {
      const card = el("button", { type: "button", testid: "card", class: "card pending", disabled: "" }, `${k.title} (adding…)`);
      row.append(card);
      return row;
    }
    const id = k.id;
    const card = el("button", { type: "button", testid: "card", class: "card", fk: `card:${id}`, "aria-pressed": String(selectedId === id) },
      `#${id} ${k.title} · ${k.done}/${k.total}`);
    card.addEventListener("click", () => { select(id); render(); });
    const moves = el("span", { class: "moves" });
    const ci = COLS.indexOf(c);
    const sideBlocked = (to: Column) => cols[to].status !== "ok" || (to === "doing" && doingFull);
    if (ci > 0) moves.append(btn("left", "left", () => onMove(id, "left"), { title: `Move to ${NAMES[COLS[ci - 1]]}`, fk: `left:${id}`, disabled: sideBlocked(COLS[ci - 1]) }));
    if (ci < COLS.length - 1) moves.append(btn("right", "right", () => onMove(id, "right"), { title: `Move to ${NAMES[COLS[ci + 1]]}`, fk: `right:${id}`, disabled: sideBlocked(COLS[ci + 1]) }));
    if (i > 0) moves.append(btn("up", "up", () => onMove(id, "up"), { title: "Move up", fk: `up:${id}` }));
    if (i < n - 1) moves.append(btn("down", "down", () => onMove(id, "down"), { title: "Move down", fk: `down:${id}` }));
    row.append(card, moves);
    return row;
  }

  function renderDetail(view: View): void {
    const errs: HTMLElement[] = [];
    if (renameError) errs.push(errorLine("rename-error", renameError));
    if (itemError) errs.push(errorLine("item-error", itemError));
    fill(detailErrors, ...errs);
    const s = session;
    if (!s) return;
    const f = findIn(view, s.cardId);
    s.header.textContent = f ? `#${s.cardId} ${f.card.title}` : `#${s.cardId}`;
    s.where.textContent = f ? `in ${NAMES[f.col]}` : "";
    if (s.status === "loading") {
      fill(s.checklist, el("p", { class: "muted" }, "loading checklist"));
      s.progress.hidden = true;
      s.progress.textContent = "";
    } else if (s.status === "error") {
      fill(s.checklist, el("p", { class: "error", role: "alert" }, `checklist error: ${s.error}`),
        btn("retry-checklist", "Retry", () => s === session && loadChecklist(s, false), { fk: "retry-checklist" }));
      s.progress.hidden = true;
      s.progress.textContent = "";
    } else {
      const items = checklistView(s);
      fill(s.checklist, ...items.map(it => {
        const row = el("div", { class: "item-row" });
        const label = it.id === null ? `[ ] ${it.text} (adding…)` : `${it.done ? "[x]" : "[ ]"} ${it.text}`;
        row.append(el("span", { testid: "item", class: it.id === null ? "pending" : "" }, label));
        if (it.id !== null) {
          const itemId = it.id;
          row.append(btn("toggle", "toggle", () => onToggle(s, itemId), { title: it.done ? "Mark not done" : "Mark done", fk: `toggle:${itemId}` }));
        }
        return row;
      }));
      s.progress.hidden = false;
      s.progress.textContent = `${items.filter(i => i.done).length}/${items.length} done`;
    }
    s.addItemBtn.disabled = s.status !== "ok";
  }

  // ---------- start ----------
  fill(detail, emptyDetail, detailErrors);
  for (const c of COLS) loadColumn(c, false);
  render();

  return {
    dispose() {
      disposed = true;
      host.replaceChildren();
    },
  };
}
