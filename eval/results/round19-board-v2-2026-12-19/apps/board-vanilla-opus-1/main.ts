import * as api from "./api.js";
import type { Card, Column, Item, Archived } from "./api.js";

// ---------- helpers ----------

const COLUMNS: Column[] = ["todo", "doing", "done"];
const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type Attrs = Record<string, string | boolean | ((e: Event) => void) | undefined>;
type Child = Node | string | null | undefined | false;

function h(tag: string, attrs: Attrs = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, ""), v as EventListener);
    else if (k === "testid") el.setAttribute("data-testid", String(v));
    else if (k === "class") el.className = String(v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

function button(testid: string, label: string, onClick: () => void, extra: Attrs = {}): HTMLElement {
  return h("button", { type: "button", testid, onclick: onClick, ...extra }, label);
}

function input(testid: string, placeholder: string, onEnter: () => void): HTMLInputElement {
  const el = h("input", { type: "text", testid, placeholder, "aria-label": placeholder, maxlength: "500" }) as HTMLInputElement;
  el.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); onEnter(); } });
  return el;
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

// ---------- board page ----------

type Load<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; value: T };

/** An optimistic write still waiting for the server. The screen is the server's last word with these replayed on top. */
type Op =
  | { k: "move"; id: number; col: Column; index: number }
  | { k: "add"; tmp: number; title: string }
  | { k: "archive"; id: number }
  | { k: "rename"; id: number; title: string }
  | { k: "toggle"; cardId: number; itemId: number; done: boolean }
  | { k: "additem"; cardId: number; tmp: number; text: string };

type ShownCard = { key: string; id: number | null; title: string; done: number; total: number; pending: boolean };
type ShownItem = { key: string; id: number | null; text: string; done: boolean; pending: boolean };

function mountBoard(root: HTMLElement): () => void {
  let alive = true;
  const cols: Record<Column, Load<Card[]>> = { todo: { status: "loading" }, doing: { status: "loading" }, done: { status: "loading" } };
  const colReq: Record<Column, number> = { todo: 0, doing: 0, done: 0 };
  let ops: Op[] = [];
  let tmpSeq = 0;
  /** the server's last known state of each checklist item, keyed `${cardId}:${itemId}` */
  const itemBase = new Map<string, boolean>();

  let selected: number | null = null;
  let selectedTitle = "";
  let checklist: (Load<Item[]> & { cardId: number }) | null = null;
  let checklistReq = 0;

  let moveError = "", addError = "", archiveError = "", renameError = "", itemError = "";

  const removeOp = (op: Op) => { ops = ops.filter(o => o !== op); };
  const itemKey = (cardId: number, itemId: number) => `${cardId}:${itemId}`;

  // --- the server's state ---

  function baseCard(id: number): Card | undefined {
    for (const c of COLUMNS) {
      const s = cols[c];
      if (s.status === "ok") { const card = s.value.find(x => x.id === id); if (card) return card; }
    }
    return undefined;
  }

  function loadColumn(col: Column) {
    const token = ++colReq[col];
    cols[col] = { status: "loading" };
    render();
    api.fetchCards(col).then(
      cards => { if (!alive || token !== colReq[col]) return; cols[col] = { status: "ok", value: cards }; render(); },
      e => { if (!alive || token !== colReq[col]) return; cols[col] = { status: "error", message: messageOf(e) }; render(); },
    );
  }

  function loadChecklist(cardId: number) {
    const token = ++checklistReq;
    checklist = { status: "loading", cardId };
    render();
    api.fetchChecklist(cardId).then(
      items => {
        if (!alive || token !== checklistReq) return;
        for (const it of items) itemBase.set(itemKey(cardId, it.id), it.done);
        checklist = { status: "ok", value: items, cardId };
        render();
      },
      e => { if (!alive || token !== checklistReq) return; checklist = { status: "error", message: messageOf(e), cardId }; render(); },
    );
  }

  // --- what the screen shows ---

  function shownColumns(): Record<Column, ShownCard[] | null> {
    const out = {} as Record<Column, ShownCard[] | null>;
    for (const c of COLUMNS) {
      const s = cols[c];
      out[c] = s.status === "ok" ? s.value.map(x => ({ key: `c${x.id}`, id: x.id, title: x.title, done: x.done, total: x.total, pending: false })) : null;
    }
    const find = (id: number) => {
      for (const c of COLUMNS) { const i = out[c]?.findIndex(x => x.id === id) ?? -1; if (i >= 0) return { col: c, i }; }
      return null;
    };
    const finalToggle = new Map<string, { cardId: number; done: boolean }>();
    for (const op of ops) {
      switch (op.k) {
        case "move": {
          const f = find(op.id);
          if (!f) break;
          const [card] = out[f.col]!.splice(f.i, 1);
          const t = out[op.col];
          if (t) t.splice(clamp(op.index, 0, t.length), 0, card);
          break;
        }
        case "add":
          out.todo?.push({ key: `t${op.tmp}`, id: null, title: op.title, done: 0, total: 0, pending: true });
          break;
        case "archive": { const f = find(op.id); if (f) out[f.col]!.splice(f.i, 1); break; }
        case "rename": { const f = find(op.id); if (f) out[f.col]![f.i].title = op.title; break; }
        case "additem": { const f = find(op.cardId); if (f) out[f.col]![f.i].total += 1; break; }
        case "toggle": finalToggle.set(itemKey(op.cardId, op.itemId), { cardId: op.cardId, done: op.done }); break;
      }
    }
    for (const [key, t] of finalToggle) {
      const base = itemBase.get(key);
      if (base === undefined || base === t.done) continue;
      const f = find(t.cardId);
      if (f) out[f.col]![f.i].done += t.done ? 1 : -1;
    }
    return out;
  }

  function shownItems(cardId: number, items: Item[]): ShownItem[] {
    const out: ShownItem[] = items.map(it => ({ key: `i${it.id}`, id: it.id, text: it.text, done: it.done, pending: false }));
    for (const op of ops) {
      if (op.k === "toggle" && op.cardId === cardId) { const it = out.find(x => x.id === op.itemId); if (it) it.done = op.done; }
      if (op.k === "additem" && op.cardId === cardId) out.push({ key: `n${op.tmp}`, id: null, text: op.text, done: false, pending: true });
    }
    return out;
  }

  // --- actions ---

  function move(id: number, dir: "left" | "right" | "up" | "down") {
    const shown = shownColumns();
    let from: Column | null = null, i = -1;
    for (const c of COLUMNS) { const j = shown[c]?.findIndex(x => x.id === id) ?? -1; if (j >= 0) { from = c; i = j; } }
    if (!from) return;
    const ci = COLUMNS.indexOf(from);
    let col: Column, index: number;
    if (dir === "left" || dir === "right") {
      const to = COLUMNS[ci + (dir === "left" ? -1 : 1)];
      const target = to && shown[to];
      if (!target) return;
      if (to === "doing" && target.length >= WIP_LIMIT) return;
      col = to; index = target.length;
    } else {
      const list = shown[from]!;
      const j = i + (dir === "up" ? -1 : 1);
      if (j < 0 || j >= list.length || list[j].pending) return;
      col = from; index = j;
    }
    moveError = "";
    const op: Op = { k: "move", id, col, index };
    ops.push(op);
    render();
    api.moveCard(id, col, index).then(
      res => {
        if (!alive) return;
        removeOp(op);
        const card = baseCard(id);
        if (card) {
          for (const c of COLUMNS) { const s = cols[c]; if (s.status === "ok") s.value = s.value.filter(x => x.id !== id); }
          const toCol = (COLUMNS as string[]).includes(res?.column) ? (res.column as Column) : col;
          const t = cols[toCol];
          if (t.status === "ok") t.value.splice(clamp(typeof res?.index === "number" ? res.index : index, 0, t.value.length), 0, card);
        }
        render();
      },
      e => { if (!alive) return; removeOp(op); moveError = `move error: ${messageOf(e)}`; render(); },
    );
  }

  function addCard() {
    const title = newCard.value.trim();
    if (!title) return;
    addError = "";
    newCard.value = "";
    const op: Op = { k: "add", tmp: ++tmpSeq, title };
    ops.push(op);
    render();
    api.addCard("todo", title).then(
      res => {
        if (!alive) return;
        removeOp(op);
        const t = cols.todo;
        if (t.status === "ok" && !t.value.some(x => x.id === res.id)) t.value.push({ id: res.id, title: res.title ?? title, done: 0, total: 0 });
        render();
      },
      e => { if (!alive) return; removeOp(op); addError = `add error: ${messageOf(e)}`; render(); },
    );
  }

  function select(id: number) {
    if (selected === id) return;
    selected = id;
    renameError = ""; itemError = "";
    titleInput.value = ""; itemInput.value = "";
    loadChecklist(id);
  }

  function rename() {
    const id = selected;
    const title = titleInput.value.trim();
    if (id === null || !title) return;
    renameError = "";
    const op: Op = { k: "rename", id, title };
    ops.push(op);
    render();
    api.renameCard(id, title).then(
      res => { if (!alive) return; removeOp(op); const c = baseCard(id); if (c) c.title = res?.title ?? title; render(); },
      e => { if (!alive) return; removeOp(op); if (selected === id) renameError = `rename error: ${messageOf(e)}`; render(); },
    );
  }

  function archive() {
    const id = selected;
    if (id === null) return;
    archiveError = "";
    selected = null; checklist = null; checklistReq++;
    renameError = ""; itemError = "";
    const op: Op = { k: "archive", id };
    ops.push(op);
    render();
    api.archiveCard(id).then(
      () => {
        if (!alive) return;
        removeOp(op);
        for (const c of COLUMNS) { const s = cols[c]; if (s.status === "ok") s.value = s.value.filter(x => x.id !== id); }
        render();
      },
      e => { if (!alive) return; removeOp(op); archiveError = `archive error: ${messageOf(e)}`; render(); },
    );
  }

  function toggle(cardId: number, item: ShownItem) {
    if (item.id === null) return;
    const itemId = item.id, done = !item.done, key = itemKey(cardId, itemId);
    if (!itemBase.has(key)) itemBase.set(key, item.done);
    itemError = "";
    const op: Op = { k: "toggle", cardId, itemId, done };
    ops.push(op);
    render();
    api.toggleItem(cardId, itemId, done).then(
      res => {
        if (!alive) return;
        removeOp(op);
        const now = typeof res?.done === "boolean" ? res.done : done;
        const before = itemBase.get(key);
        const c = baseCard(cardId);
        if (c && before !== undefined && before !== now) c.done = clamp(c.done + (now ? 1 : -1), 0, c.total);
        itemBase.set(key, now);
        if (checklist?.status === "ok" && checklist.cardId === cardId) {
          const it = checklist.value.find(x => x.id === itemId);
          if (it) it.done = now;
        }
        render();
      },
      e => { if (!alive) return; removeOp(op); if (selected === cardId) itemError = `item error: ${messageOf(e)}`; render(); },
    );
  }

  function addItem() {
    const cardId = selected;
    const text = itemInput.value.trim();
    if (cardId === null || !text || checklist?.status !== "ok" || checklist.cardId !== cardId) return;
    itemError = "";
    itemInput.value = "";
    const op: Op = { k: "additem", cardId, tmp: ++tmpSeq, text };
    ops.push(op);
    render();
    api.addItem(cardId, text).then(
      res => {
        if (!alive) return;
        removeOp(op);
        const item: Item = { id: res.id, text: res.text ?? text, done: !!res.done };
        const c = baseCard(cardId);
        if (c) { c.total += 1; if (item.done) c.done += 1; }
        itemBase.set(itemKey(cardId, item.id), item.done);
        if (checklist?.status === "ok" && checklist.cardId === cardId && !checklist.value.some(x => x.id === item.id)) checklist.value.push(item);
        render();
      },
      e => { if (!alive) return; removeOp(op); if (selected === cardId) itemError = `item error: ${messageOf(e)}`; render(); },
    );
  }

  // --- the DOM ---

  const newCard = input("new-card", "New card title", addCard);
  const titleInput = input("title-input", "New title", rename);
  const itemInput = input("item-input", "New checklist item", addItem);
  const errorsEl = h("div", { class: "errors", "aria-live": "polite" });
  const colEls = {} as Record<Column, { head: HTMLElement; body: HTMLElement }>;
  const columnsEl = h("div", { class: "columns" });
  for (const c of COLUMNS) {
    const head = h("h2", { testid: `head-${c}` });
    const body = h("div", { class: "col-body" });
    const section = h("section", { class: "column", testid: `col-${c}` }, head, body);
    if (c === "todo") section.append(h("div", { class: "add-row" }, newCard, button("add-card", "Add card", addCard)));
    colEls[c] = { head, body };
    columnsEl.append(section);
  }
  const detailEl = h("aside", { class: "detail", testid: "detail", "aria-live": "polite" });
  root.append(h("div", { class: "board" }, errorsEl, h("div", { class: "layout" }, columnsEl, detailEl)));

  function render() {
    if (!alive) return;
    const shown = shownColumns();
    const doingFull = !shown.doing || shown.doing.length >= WIP_LIMIT;

    errorsEl.replaceChildren(
      ...[["move-error", moveError], ["add-error", addError], ["archive-error", archiveError]]
        .filter(([, m]) => m).map(([id, m]) => h("p", { class: "error", testid: id, role: "alert" }, m)),
    );

    for (const c of COLUMNS) {
      const s = cols[c], list = shown[c], { head, body } = colEls[c];
      head.textContent = list ? `${NAMES[c]} (${list.length})` : NAMES[c];
      if (s.status === "loading") { body.replaceChildren(h("p", { class: "muted" }, "loading")); continue; }
      if (s.status === "error") {
        body.replaceChildren(h("p", { class: "error" }, `error: ${s.message}`), button(`retry-${c}`, "Retry", () => loadColumn(c)));
        continue;
      }
      const ci = COLUMNS.indexOf(c);
      body.replaceChildren(...list!.map((card, i) => {
        if (card.id === null) return h("div", { class: "card-row pending" }, h("span", { class: "card", testid: "card" }, `${card.title} (adding…)`));
        const id = card.id;
        const btns: Child[] = [];
        const left = COLUMNS[ci - 1], right = COLUMNS[ci + 1];
        if (left) btns.push(button("left", "←", () => move(id, "left"), { "aria-label": `Move to ${NAMES[left]}`, disabled: !shown[left] || (left === "doing" && doingFull) }));
        if (right) btns.push(button("right", "→", () => move(id, "right"), { "aria-label": `Move to ${NAMES[right]}`, disabled: !shown[right] || (right === "doing" && doingFull) }));
        if (i > 0) btns.push(button("up", "↑", () => move(id, "up"), { "aria-label": "Move up" }));
        if (i < list!.length - 1 && !list![i + 1].pending) btns.push(button("down", "↓", () => move(id, "down"), { "aria-label": "Move down" }));
        return h("div", { class: `card-row${selected === id ? " selected" : ""}` },
          h("span", { class: "card", testid: "card", role: "button", tabindex: "0", onclick: () => { select(id); render(); },
            onkeydown: (e: Event) => { const k = (e as KeyboardEvent).key; if (k === "Enter" || k === " ") { e.preventDefault(); select(id); render(); } } },
            `#${id} ${card.title} · ${card.done}/${card.total}`),
          h("span", { class: "moves" }, ...btns));
      }));
    }

    if (selected === null) { detailEl.replaceChildren(h("p", { class: "muted" }, "select a card")); return; }
    const cardId = selected;
    let where: Column | null = null, title = selectedTitle;
    for (const c of COLUMNS) { const f = shown[c]?.find(x => x.id === cardId); if (f) { where = c; title = f.title; } }
    selectedTitle = title;

    let checklistEl: HTMLElement;
    if (!checklist || checklist.status === "loading") checklistEl = h("div", { testid: "checklist" }, h("p", { class: "muted" }, "loading checklist"));
    else if (checklist.status === "error") checklistEl = h("div", { testid: "checklist" }, h("p", { class: "error" }, `checklist error: ${checklist.message}`), button("retry-checklist", "Retry", () => loadChecklist(cardId)));
    else {
      const items = shownItems(cardId, checklist.value);
      checklistEl = h("div", { testid: "checklist" },
        h("ul", { class: "items" }, ...items.map(it => h("li", { class: "item-row" },
          h("span", { testid: "item" }, `[${it.done ? "x" : " "}] ${it.text}${it.pending ? " (adding…)" : ""}`),
          it.pending ? null : button("toggle", it.done ? "Undo" : "Done", () => toggle(cardId, it))))),
        h("p", { testid: "progress" }, `${items.filter(x => x.done).length}/${items.length} done`));
    }

    detailEl.replaceChildren(...([
      h("h3", {}, `#${cardId} ${title}`),
      h("p", { class: "muted" }, where ? `in ${NAMES[where]}` : ""),
      h("div", { class: "add-row" }, titleInput, button("rename", "Rename", rename)),
      renameError ? h("p", { class: "error", role: "alert" }, renameError) : null,
      button("archive", "Archive", archive),
      h("h4", {}, "Checklist"),
      checklistEl,
      h("div", { class: "add-row" }, itemInput, button("add-item", "Add item", addItem)),
      itemError ? h("p", { class: "error", role: "alert" }, itemError) : null,
    ].filter((x): x is HTMLElement => x !== null)));
  }

  render();
  for (const c of COLUMNS) loadColumn(c);
  return () => { alive = false; root.replaceChildren(); };
}

// ---------- archive page ----------

function mountArchive(root: HTMLElement): () => void {
  let alive = true;
  let list: Load<Archived[]> = { status: "loading" };
  let restoring: number[] = [];
  let restoreError = "";

  const listEl = h("div", { testid: "archived", class: "archived" });
  const errorEl = h("div", { "aria-live": "polite" });
  root.append(h("div", { class: "archive-page" }, h("h2", {}, "Archive"), errorEl, listEl));

  function load() {
    list = { status: "loading" };
    render();
    api.fetchArchived().then(
      cards => { if (!alive) return; list = { status: "ok", value: cards }; render(); },
      e => { if (!alive) return; list = { status: "error", message: messageOf(e) }; render(); },
    );
  }

  function restore(id: number) {
    restoreError = "";
    restoring.push(id);
    render();
    api.restoreCard(id).then(
      () => {
        if (!alive) return;
        restoring = restoring.filter(x => x !== id);
        if (list.status === "ok") list.value = list.value.filter(x => x.id !== id);
        render();
      },
      e => { if (!alive) return; restoring = restoring.filter(x => x !== id); restoreError = `restore error: ${messageOf(e)}`; render(); },
    );
  }

  function render() {
    if (!alive) return;
    errorEl.replaceChildren(...(restoreError ? [h("p", { class: "error", testid: "restore-error", role: "alert" }, restoreError)] : []));
    if (list.status === "loading") listEl.replaceChildren(h("p", { class: "muted" }, "loading archive"));
    else if (list.status === "error") listEl.replaceChildren(h("p", { class: "error" }, `archive error: ${list.message}`), button("retry-archive", "Retry", load));
    else listEl.replaceChildren(...list.value.filter(c => !restoring.includes(c.id)).map(c => h("div", { class: "card-row" },
      h("span", { class: "card", testid: "archived-card" }, `#${c.id} ${c.title}`),
      button("restore", "Restore", () => restore(c.id)))));
  }

  load();
  return () => { alive = false; root.replaceChildren(); };
}

// ---------- app shell ----------

const CSS = `
:root { --bg:#f6f7f9; --panel:#fff; --text:#1d2330; --muted:#6b7280; --border:#d9dde3; --accent:#2f6fde; --error:#b42318; }
@media (prefers-color-scheme: dark) { :root { --bg:#14171c; --panel:#1d2128; --text:#e6e8eb; --muted:#9aa2ad; --border:#333a44; --accent:#6d9cf0; --error:#f28b82; } }
body { margin:0; background:var(--bg); color:var(--text); font:14px/1.4 system-ui, sans-serif; }
.app { max-width:1200px; margin:0 auto; padding:16px; }
.tabs { display:flex; gap:8px; margin-bottom:16px; }
.tabs button[aria-selected="true"] { background:var(--accent); color:#fff; border-color:var(--accent); }
button { font:inherit; padding:4px 10px; border:1px solid var(--border); border-radius:6px; background:var(--panel); color:var(--text); cursor:pointer; }
button:disabled { opacity:.4; cursor:not-allowed; }
input { font:inherit; padding:4px 8px; border:1px solid var(--border); border-radius:6px; background:var(--panel); color:var(--text); min-width:0; flex:1; }
.layout { display:grid; grid-template-columns: 1fr 320px; gap:16px; }
.columns { display:grid; grid-template-columns: repeat(3, 1fr); gap:12px; }
@media (max-width: 900px) { .layout, .columns { grid-template-columns: 1fr; } }
.column, .detail, .archive-page { background:var(--panel); border:1px solid var(--border); border-radius:8px; padding:12px; }
.column h2 { font-size:15px; margin:0 0 8px; }
.card-row { display:flex; align-items:center; gap:6px; padding:6px; border:1px solid var(--border); border-radius:6px; margin-bottom:6px; }
.card-row.selected { border-color:var(--accent); }
.card-row.pending { opacity:.6; }
.card { flex:1; cursor:pointer; overflow-wrap:anywhere; }
.moves { display:flex; gap:2px; } .moves button { padding:2px 6px; }
.add-row { display:flex; gap:6px; margin:8px 0; }
.items { list-style:none; padding:0; margin:0; } .item-row { display:flex; gap:6px; align-items:center; justify-content:space-between; padding:2px 0; }
.muted { color:var(--muted); } .error { color:var(--error); }
`;

export default function mount(host: HTMLElement): () => void {
  document.head.append(h("style", {}, CSS));
  const page = h("main", {});
  let unmount: (() => void) | null = null;
  let current: "board" | "archive" | null = null;
  const tabBoard = button("tab-board", "Board", () => open("board"), { role: "tab" });
  const tabArchive = button("tab-archive", "Archive", () => open("archive"), { role: "tab" });
  function open(which: "board" | "archive") {
    if (current === which) return;
    unmount?.();
    current = which;
    tabBoard.setAttribute("aria-selected", String(which === "board"));
    tabArchive.setAttribute("aria-selected", String(which === "archive"));
    unmount = which === "board" ? mountBoard(page) : mountArchive(page);
  }
  host.replaceChildren(h("div", { class: "app" }, h("nav", { class: "tabs", role: "tablist" }, tabBoard, tabArchive), page));
  open("board");
  return () => { unmount?.(); host.replaceChildren(); };
}
