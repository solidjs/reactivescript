import {
  addCard,
  addItem,
  archiveCard,
  fetchArchived,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  restoreCard,
  toggleItem,
} from "./api.js";
import type { Archived, Column } from "./api.js";

const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type Dir = "left" | "right" | "up" | "down";

interface BoardCard {
  id: number | null; // null while the add is still in the air
  title: string;
  done: number;
  total: number;
}

type ColState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; cards: BoardCard[] };

interface ItemView {
  id: number | null; // null while the add is still in the air
  text: string;
  done: boolean;
}

interface Checklist {
  cardId: number;
  card: BoardCard;
  status: "loading" | "error" | "ready";
  message: string;
  items: ItemView[];
}

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else node.setAttribute(k, v);
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, testid: string, type: "button" | "submit" = "button"): HTMLButtonElement {
  return h("button", { type, "data-testid": testid }, label);
}

/** whether a move button is shown at all (nowhere to go = not shown) */
function shows(c: Column, dir: Dir, i: number, n: number): boolean {
  if (dir === "left") return c !== "todo";
  if (dir === "right") return c !== "done";
  if (dir === "up") return i > 0;
  return i < n - 1;
}

function neighbour(c: Column, dir: "left" | "right"): Column {
  return COLUMNS[COLUMNS.indexOf(c) + (dir === "left" ? -1 : 1)];
}

function boardPage(host: HTMLElement, live: () => boolean): void {
  const cols: Record<Column, ColState> = {
    todo: { status: "loading" },
    doing: { status: "loading" },
    done: { status: "loading" },
  };
  const loadSeq: Record<Column, number> = { todo: 0, doing: 0, done: 0 };
  let selected: BoardCard | null = null;
  let checklist: Checklist | null = null;
  let moveError = "";
  let addError = "";
  let archiveError = "";
  let renameError = "";
  let itemError = "";

  // ---- static skeleton (inputs live here so re-renders never wipe what is typed) ----
  const moveErrEl = h("p", { "data-testid": "move-error", role: "alert", class: "error" });
  const archiveErrEl = h("p", { "data-testid": "archive-error", role: "alert", class: "error" });
  const board = h("div", { class: "columns" });
  const headEl = {} as Record<Column, HTMLElement>;
  const bodyEl = {} as Record<Column, HTMLElement>;

  const newCardInput = h("input", {
    "data-testid": "new-card",
    type: "text",
    "aria-label": "New card title",
    placeholder: "New card",
  });
  const addCardBtn = button("Add", "add-card", "submit");
  const addErrEl = h("p", { "data-testid": "add-error", role: "alert", class: "error" });
  const addForm = h("form", { class: "add" });
  addForm.append(newCardInput, addCardBtn, addErrEl);
  addForm.addEventListener("submit", e => {
    e.preventDefault();
    addTodo();
  });

  for (const c of COLUMNS) {
    const section = h("section", { class: "column" });
    headEl[c] = h("h2", { "data-testid": `head-${c}` });
    bodyEl[c] = h("div", { "data-testid": `col-${c}` });
    section.append(headEl[c], bodyEl[c]);
    if (c === "todo") section.append(addForm);
    board.append(section);
  }

  const detail = h("aside", { "data-testid": "detail", class: "detail" });
  const emptyEl = h("p", { class: "muted" });
  const detailBody = h("div", { class: "detail-body" });
  const titleHead = h("h2");
  const colLabel = h("p", { class: "muted" });
  const titleInput = h("input", { "data-testid": "title-input", type: "text", "aria-label": "Card title" });
  const renameBtn = button("rename", "rename", "submit");
  const renameForm = h("form", { class: "row" });
  renameForm.append(titleInput, renameBtn);
  renameForm.addEventListener("submit", e => {
    e.preventDefault();
    void rename();
  });
  const renameErrEl = h("p", { class: "error", role: "alert" });
  const archiveBtn = button("archive", "archive");
  archiveBtn.addEventListener("click", () => void archive());
  const checklistEl = h("div", { "data-testid": "checklist" });
  const progressEl = h("p", { "data-testid": "progress", class: "muted" });
  const itemInput = h("input", { "data-testid": "item-input", type: "text", "aria-label": "New checklist item" });
  const addItemBtn = button("add item", "add-item", "submit");
  const itemForm = h("form", { class: "row" });
  itemForm.append(itemInput, addItemBtn);
  itemForm.addEventListener("submit", e => {
    e.preventDefault();
    void addChecklistItem();
  });
  const itemErrEl = h("p", { class: "error", role: "alert" });
  detailBody.append(titleHead, colLabel, renameForm, renameErrEl, archiveBtn, checklistEl, progressEl, itemForm, itemErrEl);
  detail.append(emptyEl, detailBody);

  const layout = h("div", { class: "layout" });
  layout.append(board, detail);
  host.append(moveErrEl, archiveErrEl, layout);

  // ---- helpers ----
  function locate(card: BoardCard): { col: Column; idx: number } | null {
    for (const c of COLUMNS) {
      const s = cols[c];
      if (s.status !== "ready") continue;
      const idx = s.cards.indexOf(card);
      if (idx >= 0) return { col: c, idx };
    }
    return null;
  }

  function blocked(c: Column, dir: Dir): boolean {
    if (dir === "up" || dir === "down") return false;
    const to = neighbour(c, dir);
    const s = cols[to];
    if (s.status !== "ready") return true;
    return to === "doing" && s.cards.length >= WIP_LIMIT;
  }

  // ---- rendering ----
  function render(): void {
    for (const c of COLUMNS) renderColumn(c);
    moveErrEl.textContent = moveError;
    addErrEl.textContent = addError;
    archiveErrEl.textContent = archiveError;
    addCardBtn.disabled = cols.todo.status !== "ready";
    renderDetail();
  }

  function renderColumn(c: Column): void {
    const s = cols[c];
    const head = headEl[c];
    const body = bodyEl[c];
    body.replaceChildren();
    if (s.status === "loading") {
      head.textContent = NAMES[c];
      body.append(h("p", { class: "muted" }, "loading"));
      return;
    }
    if (s.status === "error") {
      head.textContent = NAMES[c];
      const retry = button("retry", `retry-${c}`);
      retry.addEventListener("click", () => loadColumn(c));
      body.append(h("p", { class: "error" }, `error: ${s.message}`), retry);
      return;
    }
    head.textContent = `${NAMES[c]} (${s.cards.length})`;
    const list = h("ul");
    s.cards.forEach((card, i) => list.append(cardRow(c, card, i, s.cards.length)));
    body.append(list);
  }

  function cardRow(c: Column, card: BoardCard, i: number, n: number): HTMLLIElement {
    const li = h("li", { class: "card-row" });
    const pending = card.id === null;
    const cardBtn = h(
      "button",
      { type: "button", "data-testid": "card", class: "card" + (card === selected ? " selected" : "") },
      pending ? `${card.title} (adding…)` : `#${card.id} ${card.title} · ${card.done}/${card.total}`,
    );
    cardBtn.disabled = pending;
    cardBtn.addEventListener("click", () => select(card));
    li.append(cardBtn);
    if (!pending) {
      const moves = h("span", { class: "moves" });
      for (const dir of ["left", "right", "up", "down"] as Dir[]) {
        if (!shows(c, dir, i, n)) continue;
        const b = button(dir, dir);
        b.disabled = blocked(c, dir);
        b.addEventListener("click", () => void move(card, dir));
        moves.append(b);
      }
      li.append(moves);
    }
    return li;
  }

  function renderDetail(): void {
    const card = selected;
    detailBody.hidden = !card;
    emptyEl.hidden = !!card;
    emptyEl.textContent = card ? "" : "select a card";
    if (!card) {
      titleHead.textContent = "";
      colLabel.textContent = "";
      renameErrEl.textContent = "";
      itemErrEl.textContent = "";
      checklistEl.replaceChildren();
      progressEl.textContent = "";
      return;
    }
    titleHead.textContent = `#${card.id} ${card.title}`;
    const loc = locate(card);
    colLabel.textContent = loc ? `in ${NAMES[loc.col]}` : "";
    renameErrEl.textContent = renameError;
    itemErrEl.textContent = itemError;
    renderChecklist(checklist);
  }

  function renderChecklist(cl: Checklist | null): void {
    checklistEl.replaceChildren();
    progressEl.textContent = "";
    if (!cl) {
      addItemBtn.disabled = true;
      return;
    }
    const current: Checklist = cl;
    addItemBtn.disabled = current.status !== "ready";
    if (current.status === "loading") {
      checklistEl.append(h("p", { class: "muted" }, "loading checklist"));
      return;
    }
    if (current.status === "error") {
      checklistEl.append(h("p", { class: "error" }, `checklist error: ${current.message}`));
      return;
    }
    const ul = h("ul");
    for (const item of current.items) {
      const li = h("li", { class: "item-row" });
      const text = `[${item.done ? "x" : " "}] ${item.text}${item.id === null ? " (adding…)" : ""}`;
      li.append(h("span", { "data-testid": "item" }, text));
      if (item.id !== null) {
        const t = button("toggle", "toggle");
        t.addEventListener("click", () => void toggle(current, item));
        li.append(t);
      }
      ul.append(li);
    }
    checklistEl.append(ul);
    const done = current.items.filter(i => i.done).length;
    progressEl.textContent = `${done}/${current.items.length} done`;
  }

  // ---- loading ----
  function loadColumn(c: Column): void {
    const seq = ++loadSeq[c];
    cols[c] = { status: "loading" };
    render();
    void (async () => {
      try {
        const cards = await fetchCards(c);
        if (!live() || loadSeq[c] !== seq) return;
        cols[c] = {
          status: "ready",
          cards: cards.map(x => ({ id: x.id, title: x.title, done: x.done, total: x.total })),
        };
      } catch (e) {
        if (!live() || loadSeq[c] !== seq) return;
        cols[c] = { status: "error", message: errMsg(e) };
      }
      render();
    })();
  }

  // ---- moving ----
  async function move(card: BoardCard, dir: Dir): Promise<void> {
    const id = card.id;
    const from = locate(card);
    if (id === null || !from) return;
    const srcState = cols[from.col];
    if (srcState.status !== "ready") return;
    const srcList = srcState.cards;
    if (!shows(from.col, dir, from.idx, srcList.length) || blocked(from.col, dir)) return;

    let to: Column = from.col;
    let at: number;
    if (dir === "up") {
      at = from.idx - 1;
    } else if (dir === "down") {
      at = from.idx + 1;
    } else {
      to = neighbour(from.col, dir);
      const target = cols[to];
      if (target.status !== "ready") return;
      at = target.cards.length;
    }

    moveError = "";
    srcList.splice(from.idx, 1);
    const dest = cols[to];
    if (dest.status !== "ready") {
      srcList.splice(from.idx, 0, card);
      return;
    }
    dest.cards.splice(at, 0, card);
    render();

    try {
      await moveCard(id, to, at);
    } catch (e) {
      if (!live()) return;
      const now = locate(card);
      if (now) {
        const s = cols[now.col];
        if (s.status === "ready") s.cards.splice(now.idx, 1);
      }
      const back = cols[from.col];
      if (back.status === "ready") back.cards.splice(Math.min(from.idx, back.cards.length), 0, card);
      moveError = `move error: ${errMsg(e)}`;
    }
    if (!live()) return;
    render();
  }

  // ---- adding ----
  function addTodo(): void {
    const title = newCardInput.value.trim();
    const s = cols.todo;
    if (!title || s.status !== "ready") return;
    addError = "";
    newCardInput.value = "";
    const card: BoardCard = { id: null, title, done: 0, total: 0 };
    s.cards.push(card);
    render();
    void (async () => {
      try {
        const made = await addCard("todo", title);
        if (!live()) return;
        card.id = made.id;
      } catch (e) {
        if (!live()) return;
        const cur = cols.todo;
        if (cur.status === "ready") {
          const k = cur.cards.indexOf(card);
          if (k >= 0) cur.cards.splice(k, 1);
        }
        addError = `add error: ${errMsg(e)}`;
      }
      render();
    })();
  }

  // ---- selecting, renaming, archiving ----
  function select(card: BoardCard): void {
    if (card.id === null) return;
    const cl: Checklist = { cardId: card.id, card, status: "loading", message: "", items: [] };
    selected = card;
    checklist = cl;
    renameError = "";
    itemError = "";
    titleInput.value = "";
    itemInput.value = "";
    render();
    void loadChecklist(cl);
  }

  async function loadChecklist(cl: Checklist): Promise<void> {
    try {
      const items = await fetchChecklist(cl.cardId);
      if (!live() || checklist !== cl) return;
      cl.items = items.map(i => ({ id: i.id, text: i.text, done: i.done }));
      cl.status = "ready";
    } catch (e) {
      if (!live() || checklist !== cl) return;
      cl.status = "error";
      cl.message = errMsg(e);
    }
    render();
  }

  async function rename(): Promise<void> {
    const card = selected;
    const title = titleInput.value.trim();
    if (!card || card.id === null || !title) return;
    const id = card.id;
    const prev = card.title;
    renameError = "";
    titleInput.value = "";
    card.title = title;
    render();
    try {
      await renameCard(id, title);
    } catch (e) {
      if (!live()) return;
      card.title = prev;
      if (selected === card) renameError = `rename error: ${errMsg(e)}`;
    }
    if (!live()) return;
    render();
  }

  async function archive(): Promise<void> {
    const card = selected;
    if (!card || card.id === null) return;
    const loc = locate(card);
    if (!loc) return;
    const src = cols[loc.col];
    if (src.status !== "ready") return;
    const id = card.id;
    src.cards.splice(loc.idx, 1);
    selected = null;
    checklist = null;
    renameError = "";
    itemError = "";
    archiveError = "";
    render();
    try {
      await archiveCard(id);
    } catch (e) {
      if (!live()) return;
      const back = cols[loc.col];
      if (back.status === "ready") back.cards.splice(Math.min(loc.idx, back.cards.length), 0, card);
      archiveError = `archive error: ${errMsg(e)}`;
    }
    if (!live()) return;
    render();
  }

  // ---- checklist ----
  async function toggle(cl: Checklist, item: ItemView): Promise<void> {
    if (item.id === null) return;
    const itemId = item.id;
    const now = !item.done;
    const delta = now ? 1 : -1;
    itemError = "";
    item.done = now;
    cl.card.done += delta;
    render();
    try {
      await toggleItem(cl.cardId, itemId, now);
    } catch (e) {
      if (!live()) return;
      item.done = !now;
      cl.card.done -= delta;
      if (checklist === cl) itemError = `item error: ${errMsg(e)}`;
    }
    if (!live()) return;
    render();
  }

  async function addChecklistItem(): Promise<void> {
    const cl = checklist;
    const text = itemInput.value.trim();
    if (!cl || cl.status !== "ready" || !text) return;
    itemError = "";
    itemInput.value = "";
    const item: ItemView = { id: null, text, done: false };
    cl.items.push(item);
    cl.card.total += 1;
    render();
    try {
      const made = await addItem(cl.cardId, text);
      if (!live()) return;
      item.id = made.id;
      item.done = made.done;
    } catch (e) {
      if (!live()) return;
      const k = cl.items.indexOf(item);
      if (k >= 0) cl.items.splice(k, 1);
      cl.card.total -= 1;
      if (checklist === cl) itemError = `item error: ${errMsg(e)}`;
    }
    render();
  }

  for (const c of COLUMNS) loadColumn(c);
  render();
}

function archivePage(host: HTMLElement, live: () => boolean): void {
  let status: "loading" | "error" | "ready" = "loading";
  let message = "";
  let restoreError = "";
  const rows: Archived[] = [];

  const listEl = h("div", { "data-testid": "archived" });
  const restoreErrEl = h("p", { "data-testid": "restore-error", role: "alert", class: "error" });
  host.append(listEl, restoreErrEl);

  function render(): void {
    listEl.replaceChildren();
    if (status === "loading") {
      listEl.append(h("p", { class: "muted" }, "loading archive"));
    } else if (status === "error") {
      listEl.append(h("p", { class: "error" }, `archive error: ${message}`));
    } else {
      const ul = h("ul");
      for (const r of rows) {
        const li = h("li", { class: "card-row" });
        li.append(h("span", { "data-testid": "archived-card" }, `#${r.id} ${r.title}`));
        const restoreBtn = button("restore", "restore");
        restoreBtn.addEventListener("click", () => void restore(r));
        li.append(restoreBtn);
        ul.append(li);
      }
      listEl.append(ul);
    }
    restoreErrEl.textContent = restoreError;
  }

  async function restore(r: Archived): Promise<void> {
    const k = rows.indexOf(r);
    if (k < 0) return;
    restoreError = "";
    rows.splice(k, 1);
    render();
    try {
      await restoreCard(r.id);
    } catch (e) {
      if (!live()) return;
      rows.splice(Math.min(k, rows.length), 0, r);
      restoreError = `restore error: ${errMsg(e)}`;
    }
    if (!live()) return;
    render();
  }

  void (async () => {
    try {
      const items = await fetchArchived();
      if (!live()) return;
      rows.splice(0, rows.length, ...items);
      status = "ready";
    } catch (e) {
      if (!live()) return;
      message = errMsg(e);
      status = "error";
    }
    render();
  })();
  render();
}

const STYLE = `
:root { --bg:#f5f6f8; --panel:#ffffff; --fg:#1c2130; --muted:#6b7280; --line:#d8dce3; --accent:#3557d6; --err:#b42318; color-scheme: light; }
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) { --bg:#121417; --panel:#1b1f25; --fg:#e7eaf0; --muted:#9aa3b2; --line:#2f3640; --accent:#8aa4ff; --err:#ff8a80; color-scheme: dark; }
}
:root[data-theme="dark"] { --bg:#121417; --panel:#1b1f25; --fg:#e7eaf0; --muted:#9aa3b2; --line:#2f3640; --accent:#8aa4ff; --err:#ff8a80; color-scheme: dark; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.4 system-ui, sans-serif; }
.tabs { display: flex; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--line); }
.tabs button[aria-selected="true"] { font-weight: 600; border-color: var(--accent); }
.page { padding: 12px 16px; }
button { font: inherit; padding: 6px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: var(--fg); cursor: pointer; }
button:disabled { opacity: .45; cursor: not-allowed; }
input { font: inherit; padding: 6px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: var(--fg); min-width: 0; }
ul { list-style: none; margin: 0; padding: 0; }
.layout { display: grid; gap: 16px; grid-template-columns: 1fr; }
@media (min-width: 900px) { .layout { grid-template-columns: minmax(0, 1fr) 320px; } }
.columns { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); }
.column { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 10px; min-width: 0; }
.column h2 { font-size: 1rem; margin: 0 0 8px; }
.card-row { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; align-items: center; }
.card { flex: 1 1 140px; text-align: left; }
.card.selected { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.moves { display: flex; gap: 4px; }
.add, .row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.add input, .row input { flex: 1 1 140px; }
.error { color: var(--err); }
.muted { color: var(--muted); }
.detail { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px; align-self: start; min-width: 0; }
.detail h2 { font-size: 1.1rem; margin: 0 0 4px; overflow-wrap: anywhere; }
.detail-body > * + * { margin-top: 10px; }
.item-row { display: flex; gap: 8px; align-items: center; margin-bottom: 4px; }
`;

function injectStyles(): void {
  if (document.getElementById("sprint-board-style")) return;
  document.head.append(h("style", { id: "sprint-board-style" }, STYLE));
  // an inline empty icon, so the browser does not request a missing /favicon.ico
  if (!document.querySelector('link[rel="icon"]')) document.head.append(h("link", { rel: "icon", href: "data:," }));
}

export default function mount(root: HTMLElement): void {
  injectStyles();
  root.replaceChildren();

  const nav = h("nav", { class: "tabs", "aria-label": "Pages" });
  const tabBoard = button("Board", "tab-board");
  const tabArchive = button("Archive", "tab-archive");
  nav.append(tabBoard, tabArchive);
  const page = h("main", { class: "page" });
  root.append(nav, page);

  let current: "board" | "archive" | null = null;
  let alive: { live: boolean } | null = null;

  const show = (name: "board" | "archive"): void => {
    if (name === current) return;
    if (alive) alive.live = false;
    const token = { live: true };
    alive = token;
    const live = (): boolean => token.live;
    current = name;
    tabBoard.setAttribute("aria-selected", String(name === "board"));
    tabArchive.setAttribute("aria-selected", String(name === "archive"));
    // leaving a page discards it: the next visit starts from scratch
    page.replaceChildren();
    if (name === "board") boardPage(page, live);
    else archivePage(page, live);
  };

  tabBoard.addEventListener("click", () => show("board"));
  tabArchive.addEventListener("click", () => show("archive"));
  show("board");
}
