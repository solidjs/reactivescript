import { addCard, addItem, archiveCard, fetchArchived, fetchCards, fetchChecklist, moveCard, renameCard, restoreCard, toggleItem } from "./api.js";
import type { Archived, Column } from "./api.js";

const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
const LABEL: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type Dir = "left" | "right" | "up" | "down";
type Attrs = Record<string, string | boolean>;

/** a card as the board shows it; `id` is null while its add is still in the air */
interface BoardCard {
  id: number | null;
  title: string;
  done: number;
  total: number;
  col: Column;
  /** writes on this card not yet answered by the server */
  busy: number;
  /** counts this card's moves, so only the latest one may put it back */
  seq: number;
}
/** a checklist item; `id` is null while its add is still in the air */
interface ListItem {
  id: number | null;
  text: string;
  done: boolean;
}
interface Checklist {
  status: "loading" | "error" | "ready";
  error: string;
  items: ListItem[];
}
interface Selection {
  card: BoardCard;
  checklist: Checklist;
  renameError: string;
  itemError: string;
}
interface ColumnState {
  status: "loading" | "error" | "ready";
  error: string;
}

const CSS = `
.sprint { font: 15px/1.4 system-ui, sans-serif; color: #1b1f24; padding: 16px; box-sizing: border-box; max-width: 1100px; margin: 0 auto; }
.sprint .tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.sprint .tabs button[aria-selected="true"] { font-weight: 600; text-decoration: underline; }
.sprint button { font: inherit; padding: 4px 10px; border: 1px solid #9aa4b1; border-radius: 6px; background: #fff; cursor: pointer; }
.sprint button:disabled { opacity: .45; cursor: default; }
.sprint input { font: inherit; padding: 4px 8px; border: 1px solid #9aa4b1; border-radius: 6px; min-width: 0; max-width: 100%; box-sizing: border-box; }
.sprint h2 { font-size: 16px; margin: 0 0 8px; }
.sprint .columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.sprint .column { background: #eef1f5; border-radius: 8px; padding: 10px; min-width: 0; }
.sprint .card-row { background: #fff; border-radius: 6px; padding: 6px 8px; margin-bottom: 8px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.sprint .card { flex: 1 1 100%; cursor: pointer; overflow-wrap: anywhere; }
.sprint .card.selected { font-weight: 600; }
.sprint .moves { display: flex; gap: 4px; }
.sprint .add, .sprint .row { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
.sprint .error { color: #b42318; margin: 6px 0; }
.sprint .detail { margin-top: 16px; background: #eef1f5; border-radius: 8px; padding: 12px; }
.sprint .detail .summary p { margin: 0; }
.sprint .item-row, .sprint .archived-row { display: flex; gap: 8px; align-items: center; margin: 4px 0; flex-wrap: wrap; }
.sprint .checklist { margin-top: 8px; }
`;

type Attr = Attrs[string];
/** create an element; `text` sets its text, `testid` its data-testid, false skips an attribute */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: Node[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs) as [string, Attr][]) {
    if (value === false) continue;
    if (key === "text") node.textContent = String(value);
    else if (key === "testid") node.setAttribute("data-testid", String(value));
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  node.append(...kids);
  return node;
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export default function mount(root: HTMLElement): void {
  root.classList.add("sprint");
  if (!document.getElementById("sprint-board-style")) document.head.append(h("style", { id: "sprint-board-style", text: CSS }));
  root.replaceChildren();

  const tabBoard = h("button", { testid: "tab-board", type: "button", text: "Board" });
  const tabArchive = h("button", { testid: "tab-archive", type: "button", text: "Archive" });
  const page = h("div", { class: "page" });
  root.append(h("nav", { class: "tabs" }, tabBoard, tabArchive), page);

  let current: "board" | "archive" | null = null;
  let teardown: () => void = () => {};
  const show = (name: "board" | "archive"): void => {
    if (current === name) return;
    teardown();
    current = name;
    page.replaceChildren();
    tabBoard.setAttribute("aria-selected", String(name === "board"));
    tabArchive.setAttribute("aria-selected", String(name === "archive"));
    // each visit starts the page afresh; the page it leaves stops reacting to its requests
    teardown = name === "board" ? openBoard(page) : openArchive(page);
  };
  tabBoard.addEventListener("click", () => show("board"));
  tabArchive.addEventListener("click", () => show("archive"));
  show("board");
}

function openBoard(container: HTMLElement): () => void {
  let alive = true;
  /** every card on the board, in one list; a column's cards are its entries in order */
  const cards: BoardCard[] = [];
  const state: Record<Column, ColumnState> = {
    todo: { status: "loading", error: "" },
    doing: { status: "loading", error: "" },
    done: { status: "loading", error: "" },
  };
  let moveError = "";
  let addError = "";
  let archiveError = "";
  let sel: Selection | null = null;

  const heads = {} as Record<Column, HTMLElement>;
  const bodies = {} as Record<Column, HTMLElement>;
  for (const col of COLUMNS) {
    heads[col] = h("h2", { testid: `head-${col}`, text: LABEL[col] });
    bodies[col] = h("div", { testid: `col-${col}`, class: "cards" });
  }

  const newCard = h("input", { testid: "new-card", type: "text", "aria-label": "New card title" });
  const addBtn = h("button", { testid: "add-card", type: "button", text: "Add card" });
  const addErrEl = h("p", { testid: "add-error", class: "error" });
  const addForm = h("div", { class: "add" }, newCard, addBtn);
  const moveErrEl = h("p", { testid: "move-error", class: "error" });
  const archiveErrEl = h("p", { testid: "archive-error", class: "error" });

  const titleInput = h("input", { testid: "title-input", type: "text", "aria-label": "Card title" });
  const renameBtn = h("button", { testid: "rename", type: "button", text: "Rename" });
  const renameErrEl = h("p", { class: "error" });
  const archiveBtn = h("button", { testid: "archive", type: "button", text: "Archive" });
  const titleHead = h("p", { text: "" });
  const titleCol = h("p", { text: "" });
  const summary = h("div", { class: "summary" }, titleHead, titleCol);
  const empty = h("p", { text: "select a card" });
  const checklistEl = h("div", { testid: "checklist", class: "checklist" });
  const progressEl = h("p", { testid: "progress" });
  const itemInput = h("input", { testid: "item-input", type: "text", "aria-label": "New checklist item" });
  const addItemBtn = h("button", { testid: "add-item", type: "button", text: "Add item" });
  const itemErrEl = h("p", { class: "error" });
  const controls = h("div", { class: "controls" },
    h("div", { class: "row" }, titleInput, renameBtn, archiveBtn),
    renameErrEl,
    checklistEl,
    progressEl,
    h("div", { class: "row" }, itemInput, addItemBtn),
    itemErrEl,
  );
  const detail = h("section", { testid: "detail", class: "detail" }, empty, summary, controls);

  const columnEls = COLUMNS.map(col =>
    h("section", { class: "column" }, heads[col], bodies[col], ...(col === "todo" ? [addForm, addErrEl] : [])),
  );
  container.append(
    h("div", { class: "board" }, h("div", { class: "columns" }, ...columnEls), moveErrEl, archiveErrEl, detail),
  );

  newCard.addEventListener("keydown", e => { if (e.key === "Enter") addNew(); });
  addBtn.addEventListener("click", addNew);
  titleInput.addEventListener("keydown", e => { if (e.key === "Enter") renameNow(); });
  renameBtn.addEventListener("click", renameNow);
  archiveBtn.addEventListener("click", archiveNow);
  itemInput.addEventListener("keydown", e => { if (e.key === "Enter") addItemNow(); });
  addItemBtn.addEventListener("click", addItemNow);

  function cardsIn(col: Column): BoardCard[] {
    return cards.filter(c => c.col === col);
  }

  function detach(c: BoardCard): void {
    const i = cards.indexOf(c);
    if (i >= 0) cards.splice(i, 1);
  }

  /** put a card at position `idx` of `col` (0 = top, clamped to the column's length) */
  function place(c: BoardCard, col: Column, idx: number): void {
    detach(c);
    c.col = col;
    const list = cardsIn(col);
    const i = Math.max(0, Math.min(idx, list.length));
    if (list.length === 0) cards.push(c);
    else if (i < list.length) cards.splice(cards.indexOf(list[i]), 0, c);
    else cards.splice(cards.indexOf(list[list.length - 1]) + 1, 0, c);
  }

  function render(): void {
    if (!alive) return;
    for (const col of COLUMNS) renderColumn(col);
    renderDetail();
    moveErrEl.textContent = moveError;
    addErrEl.textContent = addError;
    archiveErrEl.textContent = archiveError;
  }

  function renderColumn(col: Column): void {
    const st = state[col];
    const list = cardsIn(col);
    heads[col].textContent = st.status === "ready" ? `${LABEL[col]} (${list.length})` : LABEL[col];
    const body = bodies[col];
    body.replaceChildren();
    if (st.status === "loading") body.append(h("p", { class: "status", text: "loading" }));
    if (st.status === "error") {
      const retry = h("button", { testid: `retry-${col}`, type: "button", text: "Retry" });
      retry.addEventListener("click", () => load(col));
      body.append(h("p", { class: "status error", text: `error: ${st.error}` }), retry);
    }
    for (const c of list) body.append(cardRow(c));
  }

  function cardRow(c: BoardCard): HTMLElement {
    const label = c.id === null ? `${c.title} (adding…)` : `#${c.id} ${c.title} · ${c.done}/${c.total}`;
    const card = h("div", { testid: "card", class: sel?.card === c ? "card selected" : "card", text: label });
    card.addEventListener("click", () => select(c));
    const row = h("div", { class: "card-row" }, card);
    if (c.id !== null) row.append(moveButtons(c));
    return row;
  }

  /** the move buttons that have somewhere to go; left/right are disabled when Doing is full */
  function moveButtons(c: BoardCard): HTMLElement {
    const column = cardsIn(c.col);
    const idx = column.indexOf(c);
    const doingFull = cardsIn("doing").length >= WIP_LIMIT;
    const options: [Dir, boolean, boolean][] = [
      ["left", c.col !== "todo", c.col === "done" && doingFull],
      ["right", c.col !== "done", c.col === "todo" && doingFull],
      ["up", idx > 0, false],
      ["down", idx < column.length - 1, false],
    ];
    const box = h("div", { class: "moves" });
    for (const [dir, shown, disabled] of options) {
      if (!shown) continue;
      const b = h("button", { testid: dir, type: "button", text: dir, disabled });
      b.addEventListener("click", () => move(c, dir));
      box.append(b);
    }
    return box;
  }

  function move(c: BoardCard, dir: Dir): void {
    const id = c.id;
    if (!alive || id === null) return;
    const from = c.col;
    const fromIdx = cardsIn(from).indexOf(c);
    let to: Column = from;
    let idx: number;
    if (dir === "left" || dir === "right") {
      const j = COLUMNS.indexOf(from) + (dir === "left" ? -1 : 1);
      if (j < 0 || j >= COLUMNS.length) return;
      to = COLUMNS[j];
      if (to === "doing" && cardsIn("doing").length >= WIP_LIMIT) return;
      idx = cardsIn(to).length;
    } else {
      idx = dir === "up" ? fromIdx - 1 : fromIdx + 1;
      if (idx < 0 || idx >= cardsIn(from).length) return;
    }
    moveError = "";
    const seq = ++c.seq;
    c.busy++;
    place(c, to, idx);
    render();
    moveCard(id, to, idx).then(
      () => { c.busy--; },
      e => {
        c.busy--;
        if (!alive) return;
        if (c.seq === seq && cards.includes(c)) place(c, from, fromIdx);
        moveError = `move error: ${msg(e)}`;
        render();
      },
    );
  }

  function addNew(): void {
    const title = newCard.value.trim();
    if (!alive || !title) return;
    addError = "";
    newCard.value = "";
    const c: BoardCard = { id: null, title, done: 0, total: 0, col: "todo", busy: 1, seq: 0 };
    place(c, "todo", cardsIn("todo").length);
    render();
    addCard("todo", title).then(
      res => {
        c.busy = 0;
        if (!alive) return;
        c.id = res.id;
        render();
      },
      e => {
        c.busy = 0;
        if (!alive) return;
        detach(c);
        addError = `add error: ${msg(e)}`;
        render();
      },
    );
  }

  function load(col: Column): void {
    state[col] = { status: "loading", error: "" };
    render();
    fetchCards(col).then(
      list => {
        if (!alive) return;
        const ids = new Set(list.map(x => x.id));
        // keep this column's cards still in the air (adds, moves in), unless the server now lists them
        const kept = cardsIn(col).filter(c => c.busy > 0 && !(c.id !== null && ids.has(c.id)));
        for (const c of cardsIn(col)) detach(c);
        const fresh: BoardCard[] = list.map(x => ({ id: x.id, title: x.title, done: x.done, total: x.total, col, busy: 0, seq: 0 }));
        cards.push(...fresh, ...kept);
        state[col] = { status: "ready", error: "" };
        render();
      },
      e => {
        if (!alive) return;
        state[col] = { status: "error", error: msg(e) };
        render();
      },
    );
  }

  function select(c: BoardCard): void {
    const id = c.id;
    if (!alive || id === null) return;
    const s: Selection = {
      card: c,
      checklist: { status: "loading", error: "", items: [] },
      renameError: "",
      itemError: "",
    };
    sel = s;
    titleInput.value = "";
    itemInput.value = "";
    render();
    fetchChecklist(id).then(
      items => {
        if (!alive || sel !== s) return;
        s.checklist = { status: "ready", error: "", items: items.map(i => ({ id: i.id, text: i.text, done: i.done })) };
        render();
      },
      e => {
        if (!alive || sel !== s) return;
        s.checklist = { status: "error", error: msg(e), items: [] };
        render();
      },
    );
  }

  function renameNow(): void {
    const s = sel;
    const title = titleInput.value.trim();
    const id = s?.card.id ?? null;
    if (!alive || !s || id === null || !title) return;
    const card = s.card;
    const prev = card.title;
    s.renameError = "";
    card.title = title;
    render();
    renameCard(id, title).then(
      () => {},
      e => {
        if (!alive) return;
        card.title = prev;
        s.renameError = `rename error: ${msg(e)}`;
        render();
      },
    );
  }

  function archiveNow(): void {
    const s = sel;
    const id = s?.card.id ?? null;
    if (!alive || !s || id === null) return;
    const card = s.card;
    const col = card.col;
    const idx = cardsIn(col).indexOf(card);
    archiveError = "";
    detach(card);
    sel = null;
    render();
    archiveCard(id).then(
      () => {},
      e => {
        if (!alive) return;
        place(card, col, idx);
        archiveError = `archive error: ${msg(e)}`;
        render();
      },
    );
  }

  function renderDetail(): void {
    const s = sel;
    empty.hidden = s !== null;
    summary.hidden = s === null;
    controls.hidden = s === null;
    if (!s) return;
    const c = s.card;
    titleHead.textContent = `#${c.id} ${c.title}`;
    titleCol.textContent = `in ${LABEL[c.col]}`;
    renameErrEl.textContent = s.renameError;
    itemErrEl.textContent = s.itemError;
    const cl = s.checklist;
    checklistEl.replaceChildren();
    if (cl.status === "loading") checklistEl.textContent = "loading checklist";
    else if (cl.status === "error") checklistEl.textContent = `checklist error: ${cl.error}`;
    else for (const it of cl.items) checklistEl.append(itemRow(s, it));
    const doneCount = cl.items.filter(i => i.done).length;
    progressEl.textContent = cl.status === "ready" ? `${doneCount}/${cl.items.length} done` : "";
    addItemBtn.disabled = cl.status !== "ready";
  }

  function itemRow(s: Selection, it: ListItem): HTMLElement {
    const text = it.id === null ? `[ ] ${it.text} (adding…)` : `${it.done ? "[x]" : "[ ]"} ${it.text}`;
    const row = h("div", { class: "item-row" }, h("span", { testid: "item", text }));
    if (it.id !== null) {
      const toggle = h("button", { testid: "toggle", type: "button", text: "toggle" });
      toggle.addEventListener("click", () => toggleRow(s, it));
      row.append(toggle);
    }
    return row;
  }

  function toggleRow(s: Selection, it: ListItem): void {
    const cardId = s.card.id;
    const itemId = it.id;
    if (!alive || cardId === null || itemId === null) return;
    const prev = it.done;
    const next = !prev;
    const delta = next ? 1 : -1;
    it.done = next;
    s.card.done += delta;
    s.itemError = "";
    render();
    toggleItem(cardId, itemId, next).then(
      () => {},
      e => {
        if (!alive) return;
        it.done = prev;
        s.card.done -= delta;
        s.itemError = `item error: ${msg(e)}`;
        render();
      },
    );
  }

  function addItemNow(): void {
    const s = sel;
    const text = itemInput.value.trim();
    const cardId = s?.card.id ?? null;
    if (!alive || !s || cardId === null || !text || s.checklist.status !== "ready") return;
    const it: ListItem = { id: null, text, done: false };
    itemInput.value = "";
    s.itemError = "";
    s.checklist.items.push(it);
    s.card.total += 1;
    render();
    addItem(cardId, text).then(
      res => {
        if (!alive) return;
        it.id = res.id;
        render();
      },
      e => {
        if (!alive) return;
        s.checklist.items = s.checklist.items.filter(x => x !== it);
        s.card.total -= 1;
        s.itemError = `item error: ${msg(e)}`;
        render();
      },
    );
  }

  for (const col of COLUMNS) load(col);
  render();
  return () => { alive = false; };
}

function openArchive(container: HTMLElement): () => void {
  let alive = true;
  let status: "loading" | "error" | "ready" = "loading";
  let error = "";
  let rows: Archived[] = [];
  let restoreError = "";
  const list = h("div", { testid: "archived", class: "archived" });
  const restoreErrEl = h("p", { testid: "restore-error", class: "error" });
  container.append(h("div", { class: "archive" }, h("h2", { text: "Archive" }), list, restoreErrEl));

  function render(): void {
    if (!alive) return;
    list.replaceChildren();
    if (status === "loading") list.textContent = "loading archive";
    else if (status === "error") list.textContent = `archive error: ${error}`;
    else for (const a of rows) list.append(archivedRow(a));
    restoreErrEl.textContent = restoreError;
  }

  function archivedRow(a: Archived): HTMLElement {
    const btn = h("button", { testid: "restore", type: "button", text: "restore" });
    btn.addEventListener("click", () => restore(a));
    return h("div", { class: "archived-row" }, h("span", { testid: "archived-card", text: `#${a.id} ${a.title}` }), btn);
  }

  function restore(a: Archived): void {
    const i = rows.indexOf(a);
    if (!alive || i < 0) return;
    rows.splice(i, 1);
    restoreError = "";
    render();
    restoreCard(a.id).then(
      () => {},
      e => {
        if (!alive) return;
        rows.splice(Math.min(i, rows.length), 0, a);
        restoreError = `restore error: ${msg(e)}`;
        render();
      },
    );
  }

  fetchArchived().then(
    archived => {
      if (!alive) return;
      rows = archived.map(a => ({ id: a.id, title: a.title }));
      status = "ready";
      render();
    },
    e => {
      if (!alive) return;
      status = "error";
      error = msg(e);
      render();
    },
  );
  render();
  return () => { alive = false; };
}
