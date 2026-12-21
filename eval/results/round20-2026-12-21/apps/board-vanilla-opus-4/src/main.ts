import * as api from "./api.js";
import type { Archived, Column, Item } from "./api.js";

const COLS: Column[] = ["todo", "doing", "done"];
const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

// ---------- small DOM helpers ----------

type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { testid?: string; cls?: string; text?: string; attrs?: Record<string, string> } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.testid) el.dataset.testid = props.testid;
  if (props.cls) el.className = props.cls;
  if (props.text !== undefined) el.textContent = props.text;
  if (props.attrs) for (const [k, v] of Object.entries(props.attrs)) el.setAttribute(k, v);
  for (const c of children) if (c) el.append(c);
  return el;
}
function button(testid: string, label: string, onClick: () => void, title?: string): HTMLButtonElement {
  const b = h("button", { testid, text: label, attrs: { type: "button" } });
  if (title) { b.title = title; b.setAttribute("aria-label", title); }
  b.addEventListener("click", onClick);
  return b;
}
function errMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
/** call an API function, turning a synchronous throw into a rejection */
function call<T>(f: () => Promise<T>): Promise<T> {
  try { return Promise.resolve(f()); } catch (e) { return Promise.reject(e); }
}

// ---------- styles ----------

const CSS = `
:root { --bg:#f6f7f9; --panel:#fff; --fg:#1d2430; --muted:#687385; --line:#dde1e7; --accent:#3a63d8; --err:#c0392b; --sel:#e8eefc; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg:#15181d; --panel:#1f242b; --fg:#e6e9ee; --muted:#9aa4b2; --line:#333a44; --accent:#7d9cf0; --err:#ef7b6e; --sel:#26324a; } }
:root[data-theme="dark"] { --bg:#15181d; --panel:#1f242b; --fg:#e6e9ee; --muted:#9aa4b2; --line:#333a44; --accent:#7d9cf0; --err:#ef7b6e; --sel:#26324a; }
body { background: var(--bg); color: var(--fg); font: 14px/1.4 system-ui, sans-serif; margin: 0; }
.sb-app { max-width: 1100px; margin: 0 auto; padding: 16px; }
.sb-tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.sb-tabs button[aria-selected="true"] { background: var(--accent); color: #fff; border-color: var(--accent); }
.sb-app button { font: inherit; padding: 2px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: var(--fg); cursor: pointer; }
.sb-app button:disabled { opacity: .4; cursor: not-allowed; }
.sb-app input { font: inherit; padding: 3px 6px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: var(--fg); min-width: 0; }
.sb-board { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, 1.1fr); gap: 12px; align-items: start; }
@media (max-width: 800px) { .sb-board { grid-template-columns: 1fr; } }
.sb-col, .sb-detail, .sb-archive { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 10px; }
.sb-col h2, .sb-detail h2 { font-size: 15px; margin: 0 0 8px; }
.sb-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sb-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; border: 1px solid var(--line); border-radius: 8px; padding: 6px; }
.sb-row.sel { background: var(--sel); border-color: var(--accent); }
.sb-card { flex: 1 1 100%; cursor: pointer; overflow-wrap: anywhere; }
.sb-row.adding .sb-card { cursor: default; color: var(--muted); font-style: italic; }
.sb-muted { color: var(--muted); }
.sb-err { color: var(--err); margin: 6px 0; }
.sb-form { display: flex; gap: 6px; margin-top: 8px; }
.sb-form input { flex: 1; }
.sb-item-row { display: flex; align-items: center; gap: 6px; }
.sb-item-row span { flex: 1; overflow-wrap: anywhere; }
`;

// ---------- app shell ----------

interface Page { dispose(): void }

export default function mount(root: HTMLElement): void {
  root.textContent = "";
  root.append(h("style", { text: CSS }));
  const app = h("div", { cls: "sb-app" });
  const host = h("div");
  let current: { name: "board" | "archive"; page: Page } | null = null;
  const tabBoard = button("tab-board", "Board", () => open("board"));
  const tabArchive = button("tab-archive", "Archive", () => open("archive"));
  tabBoard.setAttribute("role", "tab");
  tabArchive.setAttribute("role", "tab");
  app.append(h("nav", { cls: "sb-tabs", attrs: { role: "tablist" } }, tabBoard, tabArchive), host);
  root.append(app);

  function open(name: "board" | "archive"): void {
    if (current && current.name === name) return;
    current?.page.dispose();
    host.textContent = "";
    tabBoard.setAttribute("aria-selected", String(name === "board"));
    tabArchive.setAttribute("aria-selected", String(name === "archive"));
    current = { name, page: name === "board" ? boardPage(host) : archivePage(host) };
  }
  open("board");
}

// ---------- board model ----------

type BCard = { id: number; title: string; done: number; total: number; adding?: boolean };
type LItem = Item & { adding?: boolean };
type Op =
  | { k: "move"; id: number; col: Column; index: number }
  | { k: "rename"; id: number; title: string }
  | { k: "archive"; id: number }
  | { k: "add"; tempId: number; title: string }
  | { k: "toggle"; cardId: number; itemId: number; done: boolean; delta: number }
  | { k: "additem"; cardId: number; tempId: number; text: string };
type World = { cols: Record<Column, BCard[]>; lists: Map<number, LItem[]> };

function findCard(w: World, id: number): { col: Column; index: number; card: BCard } | null {
  for (const col of COLS) {
    const index = w.cols[col].findIndex(c => c.id === id);
    if (index >= 0) return { col, index, card: w.cols[col][index] };
  }
  return null;
}
function cloneWorld(w: World): World {
  const lists = new Map<number, LItem[]>();
  for (const [k, v] of w.lists) lists.set(k, v.map(i => ({ ...i })));
  return { cols: { todo: w.cols.todo.map(c => ({ ...c })), doing: w.cols.doing.map(c => ({ ...c })), done: w.cols.done.map(c => ({ ...c })) }, lists };
}
/** apply one write to a world (the pending layer, or the confirmed base once the server accepted it) */
function applyOp(w: World, op: Op): void {
  switch (op.k) {
    case "move": {
      const f = findCard(w, op.id);
      if (!f) return;
      w.cols[f.col].splice(f.index, 1);
      const dest = w.cols[op.col];
      dest.splice(Math.max(0, Math.min(op.index, dest.length)), 0, f.card);
      return;
    }
    case "rename": {
      const f = findCard(w, op.id);
      if (f) f.card.title = op.title;
      return;
    }
    case "archive": {
      const f = findCard(w, op.id);
      if (f) w.cols[f.col].splice(f.index, 1);
      return;
    }
    case "add":
      if (!findCard(w, op.tempId)) w.cols.todo.push({ id: op.tempId, title: op.title, done: 0, total: 0, adding: op.tempId < 0 });
      return;
    case "toggle": {
      let change = op.delta;
      const list = w.lists.get(op.cardId);
      if (list) {
        const it = list.find(i => i.id === op.itemId);
        if (!it || it.done === op.done) change = 0;
        else it.done = op.done;
      }
      const f = findCard(w, op.cardId);
      if (f && change) f.card.done = Math.max(0, Math.min(f.card.total, f.card.done + change));
      return;
    }
    case "additem": {
      const list = w.lists.get(op.cardId);
      if (list) {
        if (list.some(i => i.id === op.tempId)) return;
        list.push({ id: op.tempId, text: op.text, done: false, adding: op.tempId < 0 });
      }
      const f = findCard(w, op.cardId);
      if (f) f.card.total += 1;
      return;
    }
  }
}

type LoadState = { state: "loading" | "error" | "ready"; error: string; seq: number };

function boardPage(host: HTMLElement): Page {
  let alive = true;
  let seqCounter = 0;
  let tempCounter = 0;
  const nextTemp = () => -(++tempCounter);

  // confirmed state (what the server said, plus accepted writes) and the writes still out
  const base: World = { cols: { todo: [], doing: [], done: [] }, lists: new Map() };
  const status: Record<Column, LoadState> = {
    todo: { state: "loading", error: "", seq: 0 },
    doing: { state: "loading", error: "", seq: 0 },
    done: { state: "loading", error: "", seq: 0 },
  };
  let pending: Op[] = [];
  let writesOut = 0;
  const staleCols = new Set<Column>();
  const staleLists = new Set<number>();

  let moveError = "", addError = "", archiveError = "";
  let selected: number | null = null;
  let checklist: LoadState = { state: "loading", error: "", seq: 0 };
  let renameError = "", itemError = "";

  let view: World = base;
  const derive = (): World => { const w = cloneWorld(base); for (const op of pending) applyOp(w, op); return w; };

  // ----- static skeleton -----
  const colEls = {} as Record<Column, { head: HTMLHeadingElement; body: HTMLDivElement }>;
  const board = h("div", { cls: "sb-board" });
  const moveErrHost = h("div");
  const archiveErrHost = h("div");
  const newCard = h("input", { testid: "new-card", attrs: { type: "text", placeholder: "New card title", "aria-label": "New card title" } });
  const addBtn = button("add-card", "Add", () => addCard());
  newCard.addEventListener("keydown", e => { if (e.key === "Enter") addCard(); });
  const addErrHost = h("div");
  for (const col of COLS) {
    const head = h("h2", { testid: `head-${col}` });
    const body = h("div");
    colEls[col] = { head, body };
    const section = h("section", { testid: `col-${col}`, cls: "sb-col" }, head, body);
    if (col === "todo") section.append(h("div", { cls: "sb-form" }, newCard, addBtn), addErrHost);
    board.append(section);
  }
  const detail = h("aside", { testid: "detail", cls: "sb-detail" });
  board.append(detail);
  host.append(moveErrHost, archiveErrHost, board);

  // detail view, built once per selection so its inputs keep what the user typed
  type DetailView = {
    id: number; title: HTMLHeadingElement; where: HTMLDivElement; renameErr: HTMLDivElement;
    checklist: HTMLDivElement; itemErr: HTMLDivElement; titleInput: HTMLInputElement; itemInput: HTMLInputElement;
  };
  let dv: DetailView | null = null;

  function buildDetail(id: number): DetailView {
    const titleInput = h("input", { testid: "title-input", attrs: { type: "text", placeholder: "New title", "aria-label": "New title" } });
    const itemInput = h("input", { testid: "item-input", attrs: { type: "text", placeholder: "New item", "aria-label": "New checklist item" } });
    titleInput.addEventListener("keydown", e => { if (e.key === "Enter") renameSelected(); });
    itemInput.addEventListener("keydown", e => { if (e.key === "Enter") addItemToSelected(); });
    const v: DetailView = {
      id,
      title: h("h2", { testid: "detail-title" }),
      where: h("div", { testid: "detail-column", cls: "sb-muted" }),
      renameErr: h("div"),
      checklist: h("div", { testid: "checklist" }),
      itemErr: h("div"),
      titleInput, itemInput,
    };
    detail.textContent = "";
    detail.append(
      v.title, v.where,
      h("div", { cls: "sb-form" }, titleInput, button("rename", "Rename", () => renameSelected())),
      v.renameErr,
      h("div", { cls: "sb-form" }, button("archive", "Archive", () => archiveSelected())),
      h("h3", { text: "Checklist" }),
      v.checklist,
      h("div", { cls: "sb-form" }, itemInput, button("add-item", "Add item", () => addItemToSelected())),
      v.itemErr,
    );
    return v;
  }

  // ----- loading -----
  function loadColumn(col: Column, background: boolean): void {
    const seq = ++seqCounter;
    const st = status[col];
    st.seq = seq;
    if (!background) { st.state = "loading"; st.error = ""; render(); }
    call(() => api.fetchCards(col)).then(cards => {
      if (!alive || st.seq !== seq) return;
      const ids = new Set(cards.map(c => c.id));
      for (const other of COLS) if (other !== col) base.cols[other] = base.cols[other].filter(c => !ids.has(c.id));
      base.cols[col] = cards.map(c => ({ id: c.id, title: c.title, done: c.done, total: c.total }));
      st.state = "ready"; st.error = "";
      render();
    }, e => {
      if (!alive || st.seq !== seq) return;
      if (background && st.state === "ready") return; // keep showing what we have
      st.state = "error"; st.error = errMessage(e);
      render();
    });
  }
  function loadChecklist(id: number, background: boolean): void {
    const seq = ++seqCounter;
    checklist.seq = seq;
    if (!background) { checklist = { state: "loading", error: "", seq }; render(); }
    call(() => api.fetchChecklist(id)).then(items => {
      if (!alive || selected !== id || checklist.seq !== seq) return;
      base.lists.set(id, items.map(i => ({ id: i.id, text: i.text, done: i.done })));
      checklist = { state: "ready", error: "", seq };
      render();
    }, e => {
      if (!alive || selected !== id || checklist.seq !== seq) return;
      if (background && checklist.state === "ready") return;
      checklist = { state: "error", error: errMessage(e), seq };
      render();
    });
  }

  // ----- writes -----
  /** run a write optimistically; once no write is out, re-ask what it touched so the board catches up with others */
  function write<T>(op: Op, req: () => Promise<T>, onOk: (r: T) => void, onErr: (m: string) => void, touches: { cols: Column[]; list?: number }): void {
    pending.push(op);
    writesOut++;
    render();
    call(req).then(r => {
      if (!alive) return;
      pending = pending.filter(o => o !== op);
      onOk(r);
      settle(touches);
    }, e => {
      if (!alive) return;
      pending = pending.filter(o => o !== op);
      onErr(errMessage(e));
      settle(touches);
    });
  }
  function settle(touches: { cols: Column[]; list?: number }): void {
    writesOut--;
    for (const c of touches.cols) staleCols.add(c);
    if (touches.list !== undefined) staleLists.add(touches.list);
    if (writesOut === 0) {
      for (const c of staleCols) if (status[c].state === "ready") loadColumn(c, true);
      staleCols.clear();
      for (const id of staleLists) if (id === selected && checklist.state === "ready") loadChecklist(id, true);
      staleLists.clear();
    }
    render();
  }
  const colOf = (id: number): Column[] => { const f = findCard(view, id); return f ? [f.col] : []; };

  function moveCard(id: number, dir: "left" | "right" | "up" | "down"): void {
    const f = findCard(view, id);
    if (!f || f.card.adding) return;
    const ci = COLS.indexOf(f.col);
    let col = f.col, index = f.index;
    if (dir === "left" || dir === "right") {
      const ni = ci + (dir === "left" ? -1 : 1);
      if (ni < 0 || ni >= COLS.length) return;
      col = COLS[ni];
      if (status[col].state !== "ready") return;
      if (col === "doing" && view.cols.doing.length >= WIP_LIMIT) return;
      index = view.cols[col].length;
    } else {
      index = f.index + (dir === "up" ? -1 : 1);
      if (index < 0 || index >= view.cols[col].length) return;
    }
    moveError = "";
    const from = f.col;
    const op: Op = { k: "move", id, col, index };
    write(op, () => api.moveCard(id, col, index),
      () => applyOp(base, op),
      m => { moveError = `move error: ${m}`; },
      { cols: from === col ? [col] : [from, col] });
  }

  function addCard(): void {
    const title = newCard.value.trim();
    if (!title || status.todo.state !== "ready") return;
    newCard.value = "";
    addError = "";
    const tempId = nextTemp();
    const op: Op = { k: "add", tempId, title };
    write(op, () => api.addCard("todo", title),
      r => applyOp(base, { k: "add", tempId: r.id, title: typeof r.title === "string" ? r.title : title }),
      m => { addError = `add error: ${m}`; },
      { cols: ["todo"] });
  }

  function select(id: number): void {
    if (selected === id) return;
    selected = id;
    renameError = ""; itemError = "";
    dv = buildDetail(id);
    loadChecklist(id, false);
    render();
  }

  function renameSelected(): void {
    if (selected === null || !dv) return;
    const id = selected;
    const title = dv.titleInput.value.trim();
    if (!title) return;
    renameError = "";
    const op: Op = { k: "rename", id, title };
    write(op, () => api.renameCard(id, title),
      () => applyOp(base, op),
      m => { if (selected === id) renameError = `rename error: ${m}`; },
      { cols: colOf(id) });
  }

  function archiveSelected(): void {
    if (selected === null) return;
    const id = selected;
    const cols = colOf(id);
    selected = null; dv = null;
    renameError = ""; itemError = "";
    archiveError = "";
    const op: Op = { k: "archive", id };
    write(op, () => api.archiveCard(id),
      () => applyOp(base, op),
      m => { archiveError = `archive error: ${m}`; },
      { cols });
  }

  function toggle(cardId: number, item: LItem): void {
    if (item.adding) return;
    const done = !item.done;
    itemError = "";
    const op: Op = { k: "toggle", cardId, itemId: item.id, done, delta: done ? 1 : -1 };
    write(op, () => api.toggleItem(cardId, item.id, done),
      () => applyOp(base, op),
      m => { if (selected === cardId) itemError = `item error: ${m}`; },
      { cols: colOf(cardId), list: cardId });
  }

  function addItemToSelected(): void {
    if (selected === null || !dv || checklist.state !== "ready") return;
    const cardId = selected;
    const text = dv.itemInput.value.trim();
    if (!text) return;
    dv.itemInput.value = "";
    itemError = "";
    const op: Op = { k: "additem", cardId, tempId: nextTemp(), text };
    write(op, () => api.addItem(cardId, text),
      r => {
        applyOp(base, { k: "additem", cardId, tempId: r.id, text: typeof r.text === "string" ? r.text : text });
        if (r.done) applyOp(base, { k: "toggle", cardId, itemId: r.id, done: true, delta: 1 });
      },
      m => { if (selected === cardId) itemError = `item error: ${m}`; },
      { cols: colOf(cardId), list: cardId });
  }

  // ----- rendering -----
  function errorEl(testid: string, text: string): HTMLElement | null {
    return text ? h("div", { testid, cls: "sb-err", text, attrs: { role: "alert" } }) : null;
  }

  function render(): void {
    if (!alive) return;
    view = derive();
    if (selected !== null && !findCard(view, selected)) { selected = null; dv = null; }

    moveErrHost.replaceChildren(...[errorEl("move-error", moveError)].filter((x): x is HTMLElement => !!x));
    archiveErrHost.replaceChildren(...[errorEl("archive-error", archiveError)].filter((x): x is HTMLElement => !!x));
    addErrHost.replaceChildren(...[errorEl("add-error", addError)].filter((x): x is HTMLElement => !!x));
    addBtn.disabled = status.todo.state !== "ready";

    const doingFull = view.cols.doing.length >= WIP_LIMIT;
    for (const col of COLS) {
      const st = status[col];
      const { head, body } = colEls[col];
      const cards = view.cols[col];
      head.textContent = st.state === "ready" ? `${NAMES[col]} (${cards.length})` : NAMES[col];
      if (st.state === "loading") { body.replaceChildren(h("div", { cls: "sb-muted", text: "loading" })); continue; }
      if (st.state === "error") {
        body.replaceChildren(
          h("div", { cls: "sb-err", text: `error: ${st.error}` }),
          button(`retry-${col}`, "Retry", () => loadColumn(col, false)),
        );
        continue;
      }
      const ci = COLS.indexOf(col);
      const list = h("ul", { cls: "sb-list" });
      cards.forEach((c, i) => {
        const row = h("li", { cls: "sb-row" + (c.adding ? " adding" : "") + (c.id === selected ? " sel" : "") });
        const label = h("span", {
          testid: "card", cls: "sb-card",
          text: c.adding ? `${c.title} (adding…)` : `#${c.id} ${c.title} · ${c.done}/${c.total}`,
        });
        row.append(label);
        if (!c.adding) {
          label.tabIndex = 0;
          label.setAttribute("role", "button");
          label.addEventListener("click", () => select(c.id));
          label.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(c.id); } });
          if (ci > 0) {
            const b = button("left", "←", () => moveCard(c.id, "left"), "Move left");
            const target = COLS[ci - 1];
            b.disabled = status[target].state !== "ready" || (target === "doing" && doingFull);
            row.append(b);
          }
          if (ci < COLS.length - 1) {
            const b = button("right", "→", () => moveCard(c.id, "right"), "Move right");
            const target = COLS[ci + 1];
            b.disabled = status[target].state !== "ready" || (target === "doing" && doingFull);
            row.append(b);
          }
          if (i > 0) row.append(button("up", "↑", () => moveCard(c.id, "up"), "Move up"));
          if (i < cards.length - 1) row.append(button("down", "↓", () => moveCard(c.id, "down"), "Move down"));
        }
        list.append(row);
      });
      body.replaceChildren(list);
    }

    renderDetail();
  }

  function renderDetail(): void {
    if (selected === null || !dv) {
      detail.replaceChildren(h("p", { cls: "sb-muted", text: "select a card" }));
      dv = null;
      return;
    }
    const f = findCard(view, selected);
    if (!f) return;
    const id = selected;
    dv.title.textContent = `#${f.card.id} ${f.card.title}`;
    dv.where.textContent = `in ${NAMES[f.col]}`;
    dv.renameErr.replaceChildren(...[errorEl("rename-error", renameError)].filter((x): x is HTMLElement => !!x));
    dv.itemErr.replaceChildren(...[errorEl("item-error", itemError)].filter((x): x is HTMLElement => !!x));
    if (checklist.state === "loading") { dv.checklist.replaceChildren(h("div", { cls: "sb-muted", text: "loading checklist" })); return; }
    if (checklist.state === "error") { dv.checklist.replaceChildren(h("div", { cls: "sb-err", text: `checklist error: ${checklist.error}` })); return; }
    const items = view.lists.get(id) ?? [];
    const ul = h("ul", { cls: "sb-list" });
    for (const it of items) {
      const row = h("li", { cls: "sb-item-row" }, h("span", { testid: "item", text: `${it.done ? "[x]" : "[ ]"} ${it.text}${it.adding ? " (adding…)" : ""}` }));
      if (!it.adding) row.append(button("toggle", "toggle", () => toggle(id, it), it.done ? "Mark not done" : "Mark done"));
      ul.append(row);
    }
    const doneCount = items.filter(i => i.done).length;
    dv.checklist.replaceChildren(ul, h("div", { testid: "progress", cls: "sb-muted", text: `${doneCount}/${items.length} done` }));
  }

  render();
  for (const col of COLS) loadColumn(col, false);

  return { dispose() { alive = false; } };
}

// ---------- archive page ----------

function archivePage(host: HTMLElement): Page {
  let alive = true;
  let seqCounter = 0;
  let base: Archived[] = [];
  let st: LoadState = { state: "loading", error: "", seq: 0 };
  const restoring = new Set<number>();
  let restoreError = "";
  let writesOut = 0;

  const list = h("div", { testid: "archived" });
  const errHost = h("div");
  host.append(h("section", { cls: "sb-archive" }, h("h2", { text: "Archive" }), errHost, list));

  function load(background: boolean): void {
    const seq = ++seqCounter;
    st.seq = seq;
    if (!background) { st = { state: "loading", error: "", seq }; render(); }
    call(() => api.fetchArchived()).then(rows => {
      if (!alive || st.seq !== seq) return;
      base = rows.map(r => ({ id: r.id, title: r.title }));
      st = { state: "ready", error: "", seq };
      render();
    }, e => {
      if (!alive || st.seq !== seq) return;
      if (background && st.state === "ready") return;
      st = { state: "error", error: errMessage(e), seq };
      render();
    });
  }

  function restore(id: number): void {
    if (restoring.has(id)) return;
    restoreError = "";
    restoring.add(id);
    writesOut++;
    render();
    const done = () => { writesOut--; if (writesOut === 0 && st.state === "ready") load(true); render(); };
    call(() => api.restoreCard(id)).then(() => {
      if (!alive) return;
      restoring.delete(id);
      base = base.filter(r => r.id !== id);
      done();
    }, e => {
      if (!alive) return;
      restoring.delete(id);
      restoreError = `restore error: ${errMessage(e)}`;
      done();
    });
  }

  function render(): void {
    if (!alive) return;
    errHost.replaceChildren(...(restoreError ? [h("div", { testid: "restore-error", cls: "sb-err", text: restoreError, attrs: { role: "alert" } })] : []));
    if (st.state === "loading") { list.replaceChildren(h("div", { cls: "sb-muted", text: "loading archive" })); return; }
    if (st.state === "error") { list.replaceChildren(h("div", { cls: "sb-err", text: `archive error: ${st.error}` })); return; }
    const rows = base.filter(r => !restoring.has(r.id));
    if (!rows.length) { list.replaceChildren(h("div", { cls: "sb-muted", text: "nothing archived" })); return; }
    const ul = h("ul", { cls: "sb-list" });
    for (const r of rows) {
      ul.append(h("li", { cls: "sb-row" },
        h("span", { testid: "archived-card", cls: "sb-card", text: `#${r.id} ${r.title}` }),
        button("restore", "Restore", () => restore(r.id)),
      ));
    }
    list.replaceChildren(ul);
  }

  render();
  load(false);
  return { dispose() { alive = false; } };
}
