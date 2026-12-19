// Sprint board: a board page (three columns, a detail panel with a checklist) and an archive page.
//
// State model: every page keeps what the server last confirmed, plus a list of writes still in flight.
// What is shown is always "confirmed state with the pending writes replayed on top". That way a write
// that is declined simply drops out of the list and the screen goes back, without disturbing any other
// write that is still out, and a reload from the server never wipes an optimistic change in flight.
import * as api from "./api.js";
import type { Archived, Card, Column, Item } from "./api.js";

type Col = Column;
type Dir = "left" | "right" | "up" | "down";
type Status = "loading" | "error" | "ready";

const COLS: Col[] = ["todo", "doing", "done"];
const NAMES: Record<Col, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

// ---------------------------------------------------------------- helpers

function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  try { return JSON.stringify(e); } catch { return String(e); }
}

type Attrs = { testid?: string; cls?: string; text?: string; type?: string; label?: string };

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs.testid) node.dataset.testid = attrs.testid;
  if (attrs.cls) node.className = attrs.cls;
  if (attrs.text !== undefined) node.textContent = attrs.text;
  if (attrs.type) node.setAttribute("type", attrs.type);
  if (attrs.label) node.setAttribute("aria-label", attrs.label);
  node.append(...children);
  return node;
}

function setText(node: Node, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** Shows `message` in `node` (an alert line), or hides it when empty. */
function setAlert(node: HTMLElement, message: string): void {
  setText(node, message);
  node.hidden = !message;
}

type Row<T> = { el: HTMLElement; set(t: T): void };

/** Keyed list sync: reuses each row's element so focus and identity survive re-renders. */
function syncList<T>(parent: HTMLElement, cache: Map<string, Row<T>>, items: T[], keyOf: (t: T) => string, make: (t: T) => Row<T>, seen: Set<string>): void {
  items.forEach((t, i) => {
    const k = keyOf(t);
    seen.add(k);
    let row = cache.get(k);
    if (!row) { row = make(t); cache.set(k, row); }
    row.set(t);
    const at = parent.children[i];
    if (at !== row.el) parent.insertBefore(row.el, at ?? null);
  });
  while (parent.children.length > items.length) parent.lastElementChild!.remove();
}

function purge<T>(cache: Map<string, Row<T>>, seen: Set<string>): void {
  for (const k of [...cache.keys()]) if (!seen.has(k)) cache.delete(k);
}

/** A text input + submit button as a form, so Enter works too. */
function inputForm(inputId: string, buttonId: string, buttonText: string, placeholder: string, onSubmit: (input: HTMLInputElement) => void) {
  const input = h("input", { testid: inputId, type: "text", label: placeholder });
  input.placeholder = placeholder;
  input.autocomplete = "off";
  const button = h("button", { testid: buttonId, type: "submit", text: buttonText });
  const form = h("form", { cls: "inline-form" }, input, button);
  form.addEventListener("submit", ev => { ev.preventDefault(); onSubmit(input); });
  return { form, input, button };
}

interface Page { root: HTMLElement; destroy(): void }

// ---------------------------------------------------------------- board page

type VCard = { key: string; id: number | null; title: string; done: number; total: number };
type VItem = { key: string; id: number | null; text: string; done: boolean };

type Op =
  | { kind: "move"; op: number; card: number; to: Col; index: number }
  | { kind: "add"; op: number; title: string }
  | { kind: "rename"; op: number; card: number; title: string }
  | { kind: "archive"; op: number; card: number }
  | { kind: "toggle"; op: number; card: number; item: number; done: boolean }
  | { kind: "additem"; op: number; card: number; text: string };

interface ColState { status: Status; error: string; cards: Card[]; seq: number }
interface ChecklistState { card: number; status: Status; error: string; items: Item[]; seq: number }

function boardPage(): Page {
  let alive = true;
  const cols: Record<Col, ColState> = {
    todo: { status: "loading", error: "", cards: [], seq: 0 },
    doing: { status: "loading", error: "", cards: [], seq: 0 },
    done: { status: "loading", error: "", cards: [], seq: 0 },
  };
  let ops: Op[] = [];
  let opSeq = 0;
  let selected: number | null = null;
  let checklist: ChecklistState | null = null;
  const errors = { move: "", add: "", archive: "", rename: "", item: "" };

  const dropOp = (op: Op) => { ops = ops.filter(o => o !== op); };

  // ---- derived view

  function realCount(list: VCard[]): number { return list.filter(c => c.id !== null).length; }

  function findIn(v: Record<Col, VCard[] | null>, id: number) {
    for (const c of COLS) {
      const list = v[c];
      if (!list) continue;
      const i = list.findIndex(x => x.id === id);
      if (i >= 0) return { col: c, i, list };
    }
    return null;
  }

  function boardView(): Record<Col, VCard[] | null> {
    const v: Record<Col, VCard[] | null> = { todo: null, doing: null, done: null };
    for (const c of COLS) {
      if (cols[c].status === "ready") v[c] = cols[c].cards.map(x => ({ key: `c${x.id}`, id: x.id, title: x.title, done: x.done, total: x.total }));
    }
    const items = confirmedItems();
    const itemState = new Map<string, boolean>(); // replayed done-state of toggled items, for exact count deltas
    for (const op of ops) {
      if (op.kind === "add") {
        v.todo?.push({ key: `t${op.op}`, id: null, title: op.title, done: 0, total: 0 });
        continue;
      }
      const f = findIn(v, op.card);
      if (!f) continue;
      const card = f.list[f.i];
      switch (op.kind) {
        case "move": {
          const target = v[op.to];
          if (!target) break;
          f.list.splice(f.i, 1);
          target.splice(Math.max(0, Math.min(op.index, realCount(target))), 0, card);
          break;
        }
        case "rename": card.title = op.title; break;
        case "archive": f.list.splice(f.i, 1); break;
        case "toggle": {
          const k = `${op.card}:${op.item}`;
          let prev = itemState.get(k);
          if (prev === undefined) {
            const known = checklist && checklist.card === op.card ? items?.get(op.item) : undefined;
            prev = known ? known.done : !op.done;
          }
          card.done += (op.done ? 1 : 0) - (prev ? 1 : 0);
          itemState.set(k, op.done);
          break;
        }
        case "additem": card.total += 1; break;
      }
    }
    return v;
  }

  /** The confirmed checklist items when the op's card is the one loaded, for exact count deltas. */
  function confirmedItems(): Map<number, Item> | null {
    if (!checklist || checklist.status !== "ready") return null;
    return new Map(checklist.items.map(i => [i.id, i]));
  }

  function toggleDelta(op: Extract<Op, { kind: "toggle" }>, items: Map<number, Item> | null): number {
    const before = checklist && checklist.card === op.card && items?.get(op.item);
    if (before) return (op.done ? 1 : 0) - (before.done ? 1 : 0);
    return op.done ? 1 : -1;
  }

  function checklistView(): VItem[] | null {
    if (!checklist || checklist.status !== "ready") return null;
    const card = checklist.card;
    const list: VItem[] = checklist.items.map(i => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done }));
    for (const op of ops) {
      if (op.kind === "toggle" && op.card === card) {
        const it = list.find(i => i.id === op.item);
        if (it) it.done = op.done;
      } else if (op.kind === "additem" && op.card === card) {
        list.push({ key: `n${op.op}`, id: null, text: op.text, done: false });
      }
    }
    return list;
  }

  // ---- confirmed-state updates

  function confirmedCard(id: number): { col: Col; i: number; card: Card } | null {
    for (const c of COLS) {
      const i = cols[c].cards.findIndex(x => x.id === id);
      if (i >= 0) return { col: c, i, card: cols[c].cards[i] };
    }
    return null;
  }

  function columnOf(id: number): Col | null {
    const v = boardView();
    return findIn(v, id)?.col ?? confirmedCard(id)?.col ?? null;
  }

  // ---- loading

  function load(c: Col): void {
    const s = cols[c];
    s.status = "loading";
    s.error = "";
    const seq = ++s.seq;
    api.fetchCards(c).then(
      cards => {
        if (!alive || s.seq !== seq) return;
        s.status = "ready";
        s.cards = cards;
        render();
      },
      e => {
        if (!alive || s.seq !== seq) return;
        s.status = "error";
        s.error = errorText(e);
        render();
      },
    );
  }

  /** Re-reads a loaded column in the background after a write, keeping what is shown until the answer. */
  function refreshCols(list: (Col | null)[]): void {
    for (const c of new Set(list)) {
      if (!c) continue;
      const s = cols[c];
      if (s.status !== "ready") continue;
      const seq = ++s.seq;
      api.fetchCards(c).then(
        cards => {
          if (!alive || s.seq !== seq) return;
          s.cards = cards;
          dropVanishedSelection();
          render();
        },
        () => { /* keep showing what we have; the next write or reload will try again */ },
      );
    }
  }

  function loadChecklist(background: boolean): void {
    const cl = checklist;
    if (!cl) return;
    if (!background) { cl.status = "loading"; cl.error = ""; }
    const seq = ++cl.seq;
    api.fetchChecklist(cl.card).then(
      items => {
        if (!alive || checklist !== cl || cl.seq !== seq) return;
        cl.status = "ready";
        cl.error = "";
        cl.items = items;
        render();
      },
      e => {
        if (!alive || checklist !== cl || cl.seq !== seq || background) return;
        cl.status = "error";
        cl.error = errorText(e);
        render();
      },
    );
  }

  function refreshChecklist(card: number): void {
    if (checklist && checklist.card === card && checklist.status === "ready") loadChecklist(true);
  }

  function dropVanishedSelection(): void {
    if (selected !== null && !findIn(boardView(), selected)) select(null);
  }

  // ---- actions

  function select(id: number | null): void {
    if (id === selected) return;
    selected = id;
    errors.rename = "";
    errors.item = "";
    checklist = id === null ? null : { card: id, status: "loading", error: "", items: [], seq: 0 };
    buildDetailPanel();
    if (id !== null) loadChecklist(false);
    render();
  }

  function move(card: number, dir: Dir): void {
    const v = boardView();
    const f = findIn(v, card);
    if (!f) return;
    let to: Col = f.col;
    let index: number;
    if (dir === "up" || dir === "down") {
      index = dir === "up" ? f.i - 1 : f.i + 1;
      if (index < 0 || index >= realCount(f.list)) return;
    } else {
      const ci = COLS.indexOf(f.col) + (dir === "left" ? -1 : 1);
      if (ci < 0 || ci >= COLS.length) return;
      to = COLS[ci];
      const target = v[to];
      if (!target) return;
      if (to === "doing" && realCount(target) >= WIP_LIMIT) return;
      index = realCount(target);
    }
    const from = f.col;
    errors.move = "";
    const op: Op = { kind: "move", op: ++opSeq, card, to, index };
    ops.push(op);
    render();
    api.moveCard(card, to, index).then(
      r => {
        if (!alive) return;
        dropOp(op);
        const at = confirmedCard(card);
        if (at) {
          cols[at.col].cards.splice(at.i, 1);
          const col: Col = r && COLS.includes(r.column as Col) ? (r.column as Col) : to;
          const idx = r && Number.isInteger(r.index) ? r.index : index;
          if (cols[col].status === "ready") cols[col].cards.splice(Math.max(0, Math.min(idx, cols[col].cards.length)), 0, at.card);
        }
        refreshCols([from, to]);
        render();
      },
      e => {
        if (!alive) return;
        dropOp(op);
        errors.move = `move error: ${errorText(e)}`;
        refreshCols([from, to]);
        render();
      },
    );
  }

  function addCard(input: HTMLInputElement): void {
    const title = input.value.trim();
    if (!title) return;
    errors.add = "";
    input.value = "";
    const op: Op = { kind: "add", op: ++opSeq, title };
    ops.push(op);
    render();
    api.addCard("todo", title).then(
      r => {
        if (!alive) return;
        dropOp(op);
        const todo = cols.todo;
        if (todo.status === "ready" && !confirmedCard(r.id)) todo.cards.push({ id: r.id, title: r.title ?? title, done: 0, total: 0 });
        refreshCols(["todo"]);
        render();
      },
      e => {
        if (!alive) return;
        dropOp(op);
        errors.add = `add error: ${errorText(e)}`;
        refreshCols(["todo"]);
        render();
      },
    );
  }

  function rename(input: HTMLInputElement): void {
    const card = selected;
    const title = input.value.trim();
    if (card === null || !title) return;
    errors.rename = "";
    const op: Op = { kind: "rename", op: ++opSeq, card, title };
    ops.push(op);
    render();
    api.renameCard(card, title).then(
      r => {
        if (!alive) return;
        dropOp(op);
        const at = confirmedCard(card);
        if (at) at.card.title = typeof r?.title === "string" ? r.title : title;
        refreshCols([columnOf(card)]);
        render();
      },
      e => {
        if (!alive) return;
        dropOp(op);
        if (selected === card) errors.rename = `rename error: ${errorText(e)}`;
        refreshCols([columnOf(card)]);
        render();
      },
    );
  }

  function archive(): void {
    const card = selected;
    if (card === null) return;
    const col = columnOf(card);
    select(null);
    errors.archive = "";
    const op: Op = { kind: "archive", op: ++opSeq, card };
    ops.push(op);
    render();
    api.archiveCard(card).then(
      () => {
        if (!alive) return;
        dropOp(op);
        const at = confirmedCard(card);
        if (at) cols[at.col].cards.splice(at.i, 1);
        refreshCols([col]);
        render();
      },
      e => {
        if (!alive) return;
        dropOp(op);
        errors.archive = `archive error: ${errorText(e)}`;
        refreshCols([col]);
        render();
      },
    );
  }

  function toggle(itemId: number): void {
    const card = selected;
    const item = checklistView()?.find(i => i.id === itemId);
    if (card === null || !item) return;
    const done = !item.done;
    errors.item = "";
    const op: Op = { kind: "toggle", op: ++opSeq, card, item: itemId, done };
    ops.push(op);
    render();
    api.toggleItem(card, itemId, done).then(
      r => {
        if (!alive) return;
        const nowDone = typeof r?.done === "boolean" ? r.done : done;
        const delta = toggleDelta({ ...op, done: nowDone }, confirmedItems());
        dropOp(op);
        const at = confirmedCard(card);
        if (at) at.card.done += delta;
        if (checklist && checklist.card === card) {
          const it = checklist.items.find(i => i.id === itemId);
          if (it) it.done = nowDone;
        }
        refreshCols([columnOf(card)]);
        refreshChecklist(card);
        render();
      },
      e => {
        if (!alive) return;
        dropOp(op);
        if (selected === card) errors.item = `item error: ${errorText(e)}`;
        refreshCols([columnOf(card)]);
        refreshChecklist(card);
        render();
      },
    );
  }

  function addItem(input: HTMLInputElement): void {
    const card = selected;
    const text = input.value.trim();
    if (card === null || !text) return;
    errors.item = "";
    input.value = "";
    const op: Op = { kind: "additem", op: ++opSeq, card, text };
    ops.push(op);
    render();
    api.addItem(card, text).then(
      r => {
        if (!alive) return;
        dropOp(op);
        const at = confirmedCard(card);
        if (at) { at.card.total += 1; if (r?.done) at.card.done += 1; }
        if (checklist && checklist.card === card && checklist.status === "ready" && !checklist.items.some(i => i.id === r.id)) {
          checklist.items.push({ id: r.id, text: r.text ?? text, done: !!r.done });
        }
        refreshCols([columnOf(card)]);
        refreshChecklist(card);
        render();
      },
      e => {
        if (!alive) return;
        dropOp(op);
        if (selected === card) errors.item = `item error: ${errorText(e)}`;
        refreshCols([columnOf(card)]);
        refreshChecklist(card);
        render();
      },
    );
  }

  // ---- DOM

  const moveError = h("p", { testid: "move-error", cls: "alert" });
  const archiveError = h("p", { testid: "archive-error", cls: "alert" });
  const addError = h("p", { testid: "add-error", cls: "alert" });
  moveError.setAttribute("role", "alert");
  archiveError.setAttribute("role", "alert");
  addError.setAttribute("role", "alert");

  const cardRows = new Map<string, Row<{ c: VCard; col: Col; i: number; v: Record<Col, VCard[] | null> }>>();
  type ColDom = { section: HTMLElement; head: HTMLElement; body: HTMLElement; list: HTMLElement; shown: string };
  const colDom = {} as Record<Col, ColDom>;
  const newCard = inputForm("new-card", "add-card", "Add card", "New card title", addCard);

  const columnsEl = h("div", { cls: "columns" });
  for (const c of COLS) {
    const head = h("h2", { testid: `head-${c}`, cls: "col-head" });
    const body = h("div", { cls: "col-body" });
    const list = h("ul", { cls: "cards" });
    list.setAttribute("aria-label", NAMES[c]);
    const section = h("section", { testid: `col-${c}`, cls: "column" }, head, body);
    if (c === "todo") section.append(newCard.form, addError);
    columnsEl.append(section);
    colDom[c] = { section, head, body, list, shown: "" };
  }

  const DIR_LABEL: Record<Dir, [string, string]> = {
    left: ["\u2190", "Move left"], right: ["\u2192", "Move right"], up: ["\u2191", "Move up"], down: ["\u2193", "Move down"],
  };

  function makeCardRow(): Row<{ c: VCard; col: Col; i: number; v: Record<Col, VCard[] | null> }> {
    const li = h("li", { cls: "card-row" });
    const btn = h("button", { testid: "card", type: "button", cls: "card" });
    const dirs = {} as Record<Dir, HTMLButtonElement>;
    for (const d of ["left", "up", "down", "right"] as Dir[]) {
      const b = h("button", { testid: d, type: "button", cls: "move", text: DIR_LABEL[d][0], label: DIR_LABEL[d][1] });
      b.title = DIR_LABEL[d][1];
      dirs[d] = b;
    }
    let id: number | null = null;
    btn.addEventListener("click", () => { if (id !== null) select(id); });
    for (const d of Object.keys(dirs) as Dir[]) dirs[d].addEventListener("click", () => { if (id !== null) move(id, d); });
    let shape = "";
    return {
      el: li,
      set({ c, col, i, v }) {
        id = c.id;
        const temp = c.id === null;
        setText(btn, temp ? `${c.title} (adding\u2026)` : `#${c.id} ${c.title} \u00b7 ${c.done}/${c.total}`);
        btn.disabled = temp;
        btn.setAttribute("aria-pressed", String(!temp && c.id === selected));
        li.classList.toggle("selected", !temp && c.id === selected);
        li.classList.toggle("pending", temp);
        const list = v[col]!;
        const doingFull = (v.doing ? realCount(v.doing) : 0) >= WIP_LIMIT;
        const ci = COLS.indexOf(col);
        const show: Dir[] = [];
        if (!temp) {
          if (ci > 0 && v[COLS[ci - 1]]) show.push("left");
          if (i > 0) show.push("up");
          if (i < realCount(list) - 1) show.push("down");
          if (ci < COLS.length - 1 && v[COLS[ci + 1]]) show.push("right");
        }
        dirs.right.disabled = col === "todo" && (doingFull || !v.doing);
        dirs.left.disabled = col === "done" && (doingFull || !v.doing);
        const nextShape = show.join(",");
        if (nextShape !== shape || li.firstChild !== btn) {
          shape = nextShape;
          li.replaceChildren(btn, ...show.map(d => dirs[d]));
        }
      },
    };
  }

  function renderColumns(v: Record<Col, VCard[] | null>): void {
    const seen = new Set<string>();
    for (const c of COLS) {
      const s = cols[c];
      const d = colDom[c];
      const list = v[c];
      setText(d.head, list ? `${NAMES[c]} (${list.length})` : NAMES[c]);
      if (s.status === "loading") {
        if (d.shown !== "loading") { d.body.replaceChildren(h("p", { cls: "muted", text: "loading" })); d.shown = "loading"; }
      } else if (s.status === "error") {
        const key = `error:${s.error}`;
        if (d.shown !== key) {
          const retry = h("button", { testid: `retry-${c}`, type: "button", text: "Retry" });
          retry.addEventListener("click", () => { load(c); render(); });
          d.body.replaceChildren(h("p", { cls: "alert", text: `error: ${s.error}` }), retry);
          d.shown = key;
        }
      } else {
        if (d.shown !== "ready") { d.body.replaceChildren(d.list); d.shown = "ready"; }
      }
    }
    // Sync lists after statuses so rows moving between columns land in the right place.
    for (const c of COLS) {
      const list = v[c];
      if (!list) continue;
      syncList(colDom[c].list, cardRows, list.map((card, i) => ({ c: card, col: c, i, v })), x => x.c.key, makeCardRow, seen);
    }
    purge(cardRows, seen);
  }

  // detail
  const detail = h("aside", { testid: "detail", cls: "detail" });
  detail.setAttribute("aria-live", "polite");
  const emptyDetail = h("p", { cls: "muted", text: "select a card" });
  let panel: {
    root: HTMLElement; heading: HTMLElement; where: HTMLElement; renameError: HTMLElement; itemError: HTMLElement;
    checklist: HTMLElement; items: HTMLElement; progress: HTMLElement; shown: string;
    rows: Map<string, Row<VItem>>;
  } | null = null;

  function buildDetailPanel(): void {
    if (selected === null) { panel = null; detail.replaceChildren(emptyDetail); return; }
    const heading = h("h2", { cls: "detail-title" });
    const where = h("p", { cls: "muted" });
    const renameForm = inputForm("title-input", "rename", "Rename", "New title", rename);
    const renameError = h("p", { cls: "alert" });
    renameError.setAttribute("role", "alert");
    const archiveBtn = h("button", { testid: "archive", type: "button", cls: "danger", text: "Archive" });
    archiveBtn.addEventListener("click", archive);
    const items = h("ul", { cls: "items" });
    const checklistEl = h("div", { testid: "checklist", cls: "checklist" });
    const progress = h("p", { testid: "progress", cls: "progress" });
    const itemForm = inputForm("item-input", "add-item", "Add item", "New checklist item", addItem);
    const itemError = h("p", { cls: "alert" });
    itemError.setAttribute("role", "alert");
    const root = h("div", { cls: "panel" },
      heading, where, renameForm.form, renameError, archiveBtn,
      h("h3", { text: "Checklist" }), checklistEl, itemForm.form, itemError);
    panel = { root, heading, where, renameError, itemError, checklist: checklistEl, items, progress, shown: "", rows: new Map() };
    detail.replaceChildren(root);
  }

  function makeItemRow(): Row<VItem> {
    const li = h("li", { cls: "item-row" });
    const text = h("span", { testid: "item", cls: "item" });
    const btn = h("button", { testid: "toggle", type: "button", cls: "toggle", text: "Toggle" });
    let id: number | null = null;
    btn.addEventListener("click", () => { if (id !== null) toggle(id); });
    let hasBtn = false;
    li.append(text);
    return {
      el: li,
      set(it) {
        id = it.id;
        const temp = it.id === null;
        setText(text, `[${it.done ? "x" : " "}] ${it.text}${temp ? " (adding\u2026)" : ""}`);
        li.classList.toggle("pending", temp);
        btn.setAttribute("aria-label", `Mark "${it.text}" ${it.done ? "not done" : "done"}`);
        if (temp === hasBtn) { hasBtn = !temp; li.replaceChildren(...(hasBtn ? [text, btn] : [text])); }
      },
    };
  }

  function renderDetail(v: Record<Col, VCard[] | null>): void {
    if (!panel || selected === null) return;
    const f = findIn(v, selected);
    if (!f) return;
    const card = f.list[f.i];
    setText(panel.heading, `#${card.id} ${card.title}`);
    setText(panel.where, `in ${NAMES[f.col]}`);
    setAlert(panel.renameError, errors.rename);
    setAlert(panel.itemError, errors.item);
    const cl = checklist;
    const items = checklistView();
    if (!cl || cl.status === "loading") {
      if (panel.shown !== "loading") { panel.checklist.replaceChildren(h("p", { cls: "muted", text: "loading checklist" })); panel.shown = "loading"; }
    } else if (cl.status === "error") {
      const key = `error:${cl.error}`;
      if (panel.shown !== key) { panel.checklist.replaceChildren(h("p", { cls: "alert", text: `checklist error: ${cl.error}` })); panel.shown = key; }
    } else if (items) {
      if (panel.shown !== "ready") { panel.checklist.replaceChildren(panel.items, panel.progress); panel.shown = "ready"; }
      const seen = new Set<string>();
      syncList(panel.items, panel.rows, items, i => i.key, makeItemRow, seen);
      purge(panel.rows, seen);
      setText(panel.progress, `${items.filter(i => i.done).length}/${items.length} done`);
    }
  }

  const root = h("div", { cls: "board-page" },
    h("div", { cls: "alerts" }, moveError, archiveError),
    h("div", { cls: "board-layout" }, columnsEl, detail));

  function render(): void {
    if (!alive) return;
    const v = boardView();
    renderColumns(v);
    renderDetail(v);
    setAlert(moveError, errors.move);
    setAlert(archiveError, errors.archive);
    setAlert(addError, errors.add);
  }

  buildDetailPanel();
  for (const c of COLS) load(c);
  render();

  return { root, destroy() { alive = false; } };
}

// ---------------------------------------------------------------- archive page

function archivePage(): Page {
  let alive = true;
  const state: { status: Status; error: string; items: Archived[]; seq: number } = { status: "loading", error: "", items: [], seq: 0 };
  let restoring: number[] = []; // card ids with a restore in flight
  let restoreError = "";

  function load(background: boolean): void {
    if (!background) { state.status = "loading"; state.error = ""; }
    const seq = ++state.seq;
    api.fetchArchived().then(
      items => {
        if (!alive || state.seq !== seq) return;
        state.status = "ready";
        state.error = "";
        state.items = items;
        render();
      },
      e => {
        if (!alive || state.seq !== seq || background) return;
        state.status = "error";
        state.error = errorText(e);
        render();
      },
    );
  }

  function restore(id: number): void {
    if (restoring.includes(id)) return;
    restoreError = "";
    restoring.push(id);
    render();
    const done = () => { const i = restoring.indexOf(id); if (i >= 0) restoring.splice(i, 1); };
    api.restoreCard(id).then(
      () => {
        if (!alive) return;
        done();
        state.items = state.items.filter(a => a.id !== id);
        if (state.status === "ready") load(true);
        render();
      },
      e => {
        if (!alive) return;
        done();
        restoreError = `restore error: ${errorText(e)}`;
        if (state.status === "ready") load(true);
        render();
      },
    );
  }

  const list = h("div", { testid: "archived", cls: "archived" });
  const ul = h("ul", { cls: "archived-list" });
  const errorEl = h("p", { testid: "restore-error", cls: "alert" });
  errorEl.setAttribute("role", "alert");
  const rows = new Map<string, Row<Archived>>();
  let shown = "";

  function makeRow(): Row<Archived> {
    const text = h("span", { testid: "archived-card", cls: "archived-card" });
    const btn = h("button", { testid: "restore", type: "button", text: "Restore" });
    let id = 0;
    btn.addEventListener("click", () => restore(id));
    return {
      el: h("li", { cls: "archived-row" }, text, btn),
      set(a) { id = a.id; setText(text, `#${a.id} ${a.title}`); btn.setAttribute("aria-label", `Restore #${a.id} ${a.title}`); },
    };
  }

  function render(): void {
    if (!alive) return;
    setAlert(errorEl, restoreError);
    if (state.status === "loading") {
      if (shown !== "loading") { list.replaceChildren(h("p", { cls: "muted", text: "loading archive" })); shown = "loading"; }
    } else if (state.status === "error") {
      const key = `error:${state.error}`;
      if (shown !== key) {
        const retry = h("button", { testid: "retry-archive", type: "button", text: "Retry" });
        retry.addEventListener("click", () => { load(false); render(); });
        list.replaceChildren(h("p", { cls: "alert", text: `archive error: ${state.error}` }), retry);
        shown = key;
      }
    } else {
      const items = state.items.filter(a => !restoring.includes(a.id));
      if (shown !== "ready") { list.replaceChildren(ul); shown = "ready"; }
      const seen = new Set<string>();
      syncList(ul, rows, items, a => `a${a.id}`, makeRow, seen);
      purge(rows, seen);
      if (!items.length) {
        if (!list.querySelector(".muted")) list.append(h("p", { cls: "muted", text: "Nothing archived." }));
      } else list.querySelector(".muted")?.remove();
    }
  }

  const root = h("div", { cls: "archive-page" }, h("h2", { text: "Archive" }), errorEl, list);
  load(false);
  render();
  return { root, destroy() { alive = false; } };
}

// ---------------------------------------------------------------- shell

const CSS = `
:root { --bg:#f6f7f9; --panel:#fff; --text:#1d2330; --muted:#6b7280; --line:#d9dde5; --accent:#2f5bd3; --accent-bg:#e8eefc; --danger:#b42318; --danger-bg:#fdecea; }
@media (prefers-color-scheme: dark) { :root { --bg:#14171c; --panel:#1d2128; --text:#e6e8ec; --muted:#9aa1ad; --line:#323844; --accent:#8fb0ff; --accent-bg:#24304d; --danger:#ff8a80; --danger-bg:#3a1f1e; } }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--text); font:14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
.app { max-width:1200px; margin:0 auto; padding:16px; }
.tabs { display:flex; gap:4px; border-bottom:1px solid var(--line); margin-bottom:16px; }
.tabs button { border:0; border-bottom:2px solid transparent; background:none; color:var(--muted); padding:8px 14px; font:inherit; cursor:pointer; }
.tabs button[aria-selected="true"] { color:var(--text); border-bottom-color:var(--accent); font-weight:600; }
button { font:inherit; color:inherit; background:var(--panel); border:1px solid var(--line); border-radius:6px; padding:4px 10px; cursor:pointer; }
button:disabled { opacity:.45; cursor:not-allowed; }
button:focus-visible, input:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
input { font:inherit; color:inherit; background:var(--panel); border:1px solid var(--line); border-radius:6px; padding:5px 8px; min-width:0; flex:1; }
.board-layout { display:grid; grid-template-columns:minmax(0,1fr) 300px; gap:16px; align-items:start; }
.columns { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; }
@media (max-width: 900px) { .board-layout { grid-template-columns:1fr; } }
@media (max-width: 640px) { .columns { grid-template-columns:1fr; } }
.column, .detail, .archive-page { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:12px; }
.col-head { font-size:15px; margin:0 0 8px; }
.cards, .items, .archived-list { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:6px; }
.card-row { display:flex; gap:4px; align-items:stretch; }
.card { flex:1; text-align:left; padding:8px 10px; overflow-wrap:anywhere; }
.card-row.selected .card { border-color:var(--accent); background:var(--accent-bg); }
.pending { opacity:.65; font-style:italic; }
.move { padding:2px 7px; }
.inline-form { display:flex; gap:6px; margin-top:10px; }
.alert { color:var(--danger); background:var(--danger-bg); border-radius:6px; padding:6px 10px; margin:8px 0; }
.alert[hidden] { display:none; }
.muted { color:var(--muted); margin:4px 0; }
.detail-title { margin:0; font-size:16px; overflow-wrap:anywhere; }
.detail h3 { font-size:14px; margin:16px 0 6px; }
.danger { color:var(--danger); margin-top:10px; }
.item-row, .archived-row { display:flex; gap:8px; align-items:center; justify-content:space-between; }
.item { white-space:pre-wrap; overflow-wrap:anywhere; }
.progress { color:var(--muted); margin:8px 0 0; }
.archive-page h2 { margin:0 0 10px; font-size:16px; }
`;

/** Mounts the app into `mount` (or a new element when none is given). */
export default function start(mount?: HTMLElement | null): void {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);

  if (!mount) { mount = document.createElement("div"); document.body.append(mount); }

  const tabBoard = h("button", { testid: "tab-board", type: "button", text: "Board" });
  const tabArchive = h("button", { testid: "tab-archive", type: "button", text: "Archive" });
  const tabs = h("nav", { cls: "tabs" }, tabBoard, tabArchive);
  tabs.setAttribute("role", "tablist");
  tabBoard.setAttribute("role", "tab");
  tabArchive.setAttribute("role", "tab");
  const container = h("main", { cls: "page" });
  mount.replaceChildren(h("div", { cls: "app" }, tabs, container));

  let current: { name: "board" | "archive"; page: Page } | null = null;
  function open(name: "board" | "archive"): void {
    if (current?.name === name) return;
    current?.page.destroy();
    const page = name === "board" ? boardPage() : archivePage();
    current = { name, page };
    container.replaceChildren(page.root);
    tabBoard.setAttribute("aria-selected", String(name === "board"));
    tabArchive.setAttribute("aria-selected", String(name === "archive"));
  }
  tabBoard.addEventListener("click", () => open("board"));
  tabArchive.addEventListener("click", () => open("archive"));
  open("board");
}
