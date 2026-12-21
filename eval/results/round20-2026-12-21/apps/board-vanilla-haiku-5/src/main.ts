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

type Status = "loading" | "ok" | "error";
type Dir = "left" | "right" | "up" | "down";

/** A card on the board. `id` is null while its add is still in the air. */
interface Card {
  id: number | null;
  title: string;
  done: number;
  total: number;
}
interface Lane {
  status: Status;
  error: string;
  cards: Card[];
}
/** A checklist item. `id` is null while its add is still in the air. */
interface Item {
  id: number | null;
  text: string;
  done: boolean;
}
interface Checklist {
  status: Status;
  error: string;
  items: Item[];
}
interface Page {
  element: HTMLElement;
  start(): void;
  dispose(): void;
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

interface Opts {
  testid?: string;
  text?: string;
  cls?: string;
  attrs?: Record<string, string>;
  disabled?: boolean;
  onClick?: () => void;
  children?: (Node | string)[];
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, o: Opts = {}): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (o.testid) node.dataset.testid = o.testid;
  if (o.cls) node.className = o.cls;
  if (o.text !== undefined) node.textContent = o.text;
  for (const [k, v] of Object.entries(o.attrs ?? {})) node.setAttribute(k, v);
  if (o.disabled !== undefined) node.toggleAttribute("disabled", o.disabled);
  if (o.onClick) node.addEventListener("click", o.onClick);
  if (o.children) node.append(...o.children);
  return node;
}

const CSS = `
.sprint { --bg: #f6f7f9; --fg: #1d2330; --muted: #5b6475; --card: #ffffff; --line: #d3d8e2; --accent: #2f5fd0; --danger: #b42318;
  font: 15px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg); background: var(--bg);
  min-height: 100vh; padding: 16px; box-sizing: border-box; }
@media (prefers-color-scheme: dark) {
  .sprint { --bg: #15171c; --fg: #e7eaf0; --muted: #9aa3b2; --card: #1f232c; --line: #3a414e; --accent: #7aa2ff; --danger: #ff8a80; }
}
.sprint *, .sprint *::before, .sprint *::after { box-sizing: border-box; }
.sprint h2 { margin: 0 0 8px; font-size: 1rem; overflow-wrap: anywhere; }
.sprint p { margin: 6px 0; overflow-wrap: anywhere; }
.sprint .muted { color: var(--muted); }
.sprint .error { color: var(--danger); }
.sprint button { font: inherit; padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--fg); cursor: pointer; }
.sprint button:disabled { opacity: 0.5; cursor: not-allowed; }
.sprint input[type="text"] { font: inherit; flex: 1; min-width: 0; padding: 6px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--fg); }
.sprint button:focus-visible, .sprint input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.sprint .tabs { display: flex; gap: 8px; margin-bottom: 16px; flex-wrap: wrap; }
.sprint .tab[aria-current="page"] { border-color: var(--accent); font-weight: 600; }
.sprint .layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 300px); gap: 16px; align-items: start; }
.sprint .board { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.sprint .lane { min-width: 0; padding: 12px; background: var(--card); border: 1px solid var(--line); border-radius: 10px; }
.sprint .cards, .sprint .items, .sprint .archived-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.sprint .card-row { display: grid; gap: 4px; }
.sprint .card { display: block; width: 100%; text-align: left; padding: 8px 10px; background: var(--bg); overflow-wrap: anywhere; }
.sprint .card.selected { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.sprint .moves { display: flex; gap: 4px; flex-wrap: wrap; }
.sprint .moves button { padding: 2px 8px; font-size: 0.85rem; }
.sprint .add-form, .sprint .row { display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap; }
.sprint .detail { min-width: 0; padding: 12px; background: var(--card); border: 1px solid var(--line); border-radius: 10px; }
.sprint .detail h2 { font-size: 1.1rem; }
.sprint .item { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sprint .item span { overflow-wrap: anywhere; }
.sprint .archived-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sprint .archived-row span { overflow-wrap: anywhere; }
@media (max-width: 800px) {
  .sprint .layout, .sprint .board { grid-template-columns: minmax(0, 1fr); }
}
`;

function injectStyle(): void {
  if (document.getElementById("sprint-style")) return;
  const style = h("style", { attrs: { id: "sprint-style" } });
  style.textContent = CSS;
  document.head.append(style);
}

function createBoardPage(): Page {
  let alive = true;

  const lanes: Record<Column, Lane> = {
    todo: { status: "loading", error: "", cards: [] },
    doing: { status: "loading", error: "", cards: [] },
    done: { status: "loading", error: "", cards: [] },
  };
  let selected: Card | null = null;
  let selectSeq = 0;
  let checklist: Checklist = { status: "loading", error: "", items: [] };
  let moveError = "";
  let addError = "";
  let archiveError = "";
  let renameError = "";
  let itemError = "";

  // ---- static DOM, built once per page visit (inputs live here so typing survives re-renders)
  const laneUi = {} as Record<Column, { section: HTMLElement; head: HTMLElement; body: HTMLElement }>;
  const columnsEl = h("div", { cls: "board" });
  for (const col of COLUMNS) {
    const head = h("h2", { testid: `head-${col}`, text: NAMES[col] });
    const body = h("div");
    const section = h("section", { testid: `col-${col}`, cls: "lane", children: [head, body] });
    laneUi[col] = { section, head, body };
    columnsEl.append(section);
  }

  const newCardInput = h("input", {
    testid: "new-card",
    attrs: { type: "text", placeholder: "New card title", "aria-label": "New card title" },
  });
  const addBtn = h("button", { testid: "add-card", text: "add", attrs: { type: "submit" } });
  const addForm = h("form", { cls: "add-form", children: [newCardInput, addBtn] });
  const addErrorEl = h("p", { testid: "add-error", cls: "error" });
  laneUi.todo.section.append(addForm, addErrorEl);
  addForm.addEventListener("submit", (e) => {
    e.preventDefault();
    addCardAction();
  });

  const moveErrorEl = h("p", { testid: "move-error", cls: "error" });
  const archiveErrorEl = h("p", { testid: "archive-error", cls: "error" });

  const emptyEl = h("p", { cls: "muted", text: "select a card" });
  const titleEl = h("h2");
  const columnEl = h("p", { cls: "muted" });
  const titleInput = h("input", {
    testid: "title-input",
    attrs: { type: "text", placeholder: "Rename card", "aria-label": "New title" },
  });
  const renameBtn = h("button", { testid: "rename", text: "rename", attrs: { type: "submit" } });
  const renameForm = h("form", { cls: "row", children: [titleInput, renameBtn] });
  renameForm.addEventListener("submit", (e) => {
    e.preventDefault();
    renameAction();
  });
  const renameErrorEl = h("p", { cls: "error" });
  const archiveBtn = h("button", {
    testid: "archive",
    text: "archive",
    attrs: { type: "button" },
    onClick: () => archiveAction(),
  });
  const checklistEl = h("div", { testid: "checklist" });
  const progressEl = h("p", { testid: "progress", cls: "muted" });
  const itemInput = h("input", {
    testid: "item-input",
    attrs: { type: "text", placeholder: "New checklist item", "aria-label": "New checklist item" },
  });
  const addItemBtn = h("button", { testid: "add-item", text: "add", attrs: { type: "submit" } });
  const itemForm = h("form", { cls: "row", children: [itemInput, addItemBtn] });
  itemForm.addEventListener("submit", (e) => {
    e.preventDefault();
    addItemAction();
  });
  const itemErrorEl = h("p", { cls: "error" });
  const selectedBox = h("div", {
    children: [titleEl, columnEl, renameForm, renameErrorEl, archiveBtn, checklistEl, progressEl, itemForm, itemErrorEl],
  });
  const detailEl = h("section", { testid: "detail", cls: "detail", children: [emptyEl] });

  const element = h("div", {
    children: [
      h("div", { cls: "layout", children: [h("div", { children: [columnsEl, moveErrorEl, archiveErrorEl] }), detailEl] }),
    ],
  });

  // ---- helpers
  function laneOf(card: Card): Column | null {
    for (const col of COLUMNS) if (lanes[col].cards.includes(card)) return col;
    return null;
  }

  function canEnter(col: Column): boolean {
    if (lanes[col].status !== "ok") return false;
    return !(col === "doing" && lanes.doing.cards.length >= WIP_LIMIT);
  }

  // ---- loading
  function load(col: Column): void {
    lanes[col] = { status: "loading", error: "", cards: [] };
    render();
    fetchCards(col).then(
      (list) => {
        if (!alive) return;
        lanes[col] = {
          status: "ok",
          error: "",
          cards: list.map((c) => ({ id: c.id, title: c.title, done: c.done, total: c.total })),
        };
        render();
      },
      (e: unknown) => {
        if (!alive) return;
        lanes[col] = { status: "error", error: msg(e), cards: [] };
        render();
      },
    );
  }

  // ---- moving
  function move(card: Card, dir: Dir): void {
    const id = card.id;
    const from = laneOf(card);
    if (id === null || from === null) return;
    const fromCards = lanes[from].cards;
    const fromIndex = fromCards.indexOf(card);
    const to: Column =
      dir === "left" || dir === "right" ? COLUMNS[COLUMNS.indexOf(from) + (dir === "left" ? -1 : 1)] : from;
    const toIndex =
      dir === "left" || dir === "right" ? lanes[to].cards.length : dir === "up" ? fromIndex - 1 : fromIndex + 1;

    moveError = "";
    fromCards.splice(fromIndex, 1);
    lanes[to].cards.splice(toIndex, 0, card);
    render();

    moveCard(id, to, toIndex).then(
      () => {},
      (e: unknown) => {
        if (!alive) return;
        const now = laneOf(card);
        if (now !== null) {
          lanes[now].cards.splice(lanes[now].cards.indexOf(card), 1);
          lanes[from].cards.splice(Math.min(fromIndex, lanes[from].cards.length), 0, card);
        }
        moveError = `move error: ${msg(e)}`;
        render();
      },
    );
  }

  // ---- adding
  function addCardAction(): void {
    const title = newCardInput.value.trim();
    if (!title || lanes.todo.status !== "ok") return;
    const card: Card = { id: null, title, done: 0, total: 0 };
    newCardInput.value = "";
    addError = "";
    lanes.todo.cards.push(card);
    render();
    addCard("todo", title).then(
      (res) => {
        if (!alive) return;
        card.id = res.id;
        render();
      },
      (e: unknown) => {
        if (!alive) return;
        const at = lanes.todo.cards.indexOf(card);
        if (at >= 0) lanes.todo.cards.splice(at, 1);
        addError = `add error: ${msg(e)}`;
        render();
      },
    );
  }

  // ---- selecting and the detail
  function select(card: Card | null): void {
    if (card === selected) return;
    selected = card;
    selectSeq += 1;
    renameError = "";
    itemError = "";
    titleInput.value = "";
    itemInput.value = "";
    if (card) loadChecklist(card);
    else {
      checklist = { status: "loading", error: "", items: [] };
      render();
    }
  }

  function loadChecklist(card: Card): void {
    if (card.id === null) return;
    const id = card.id;
    const seq = selectSeq;
    checklist = { status: "loading", error: "", items: [] };
    render();
    fetchChecklist(id).then(
      (list) => {
        if (!alive || seq !== selectSeq) return;
        checklist = {
          status: "ok",
          error: "",
          items: list.map((i) => ({ id: i.id, text: i.text, done: i.done })),
        };
        render();
      },
      (e: unknown) => {
        if (!alive || seq !== selectSeq) return;
        checklist = { status: "error", error: msg(e), items: [] };
        render();
      },
    );
  }

  function renameAction(): void {
    const title = titleInput.value.trim();
    const card = selected;
    if (!title || !card || card.id === null) return;
    const id = card.id;
    const previous = card.title;
    titleInput.value = "";
    renameError = "";
    card.title = title;
    render();
    renameCard(id, title).then(
      () => {},
      (e: unknown) => {
        if (!alive) return;
        card.title = previous;
        if (selected === card) renameError = `rename error: ${msg(e)}`;
        render();
      },
    );
  }

  function archiveAction(): void {
    const card = selected;
    if (!card || card.id === null) return;
    const id = card.id;
    const from = laneOf(card);
    if (from === null) return;
    const index = lanes[from].cards.indexOf(card);
    lanes[from].cards.splice(index, 1);
    archiveError = "";
    select(null);
    archiveCard(id).then(
      () => {},
      (e: unknown) => {
        if (!alive) return;
        lanes[from].cards.splice(Math.min(index, lanes[from].cards.length), 0, card);
        archiveError = `archive error: ${msg(e)}`;
        render();
      },
    );
  }

  function toggleAction(item: Item): void {
    const card = selected;
    if (!card || card.id === null || item.id === null) return;
    const cardId = card.id;
    const itemId = item.id;
    const want = !item.done;
    itemError = "";
    item.done = want;
    card.done += want ? 1 : -1;
    render();
    toggleItem(cardId, itemId, want).then(
      () => {},
      (e: unknown) => {
        if (!alive) return;
        item.done = !want;
        card.done += want ? -1 : 1;
        if (selected === card) itemError = `item error: ${msg(e)}`;
        render();
      },
    );
  }

  function addItemAction(): void {
    const card = selected;
    const text = itemInput.value.trim();
    if (!card || card.id === null || checklist.status !== "ok" || !text) return;
    const cardId = card.id;
    const items = checklist.items;
    const item: Item = { id: null, text, done: false };
    itemInput.value = "";
    itemError = "";
    items.push(item);
    card.total += 1;
    render();
    addItem(cardId, text).then(
      (res) => {
        if (!alive) return;
        item.id = res.id;
        render();
      },
      (e: unknown) => {
        if (!alive) return;
        const at = items.indexOf(item);
        if (at >= 0) items.splice(at, 1);
        card.total -= 1;
        if (selected === card) itemError = `item error: ${msg(e)}`;
        render();
      },
    );
  }

  // ---- rendering
  function moveButton(card: Card, dir: Dir, target: Column): HTMLElement {
    const horizontal = dir === "left" || dir === "right";
    return h("button", {
      testid: dir,
      text: dir,
      attrs: { type: "button" },
      disabled: horizontal ? !canEnter(target) : false,
      onClick: () => move(card, dir),
    });
  }

  function cardRow(col: Column, index: number): HTMLElement {
    const lane = lanes[col];
    const card = lane.cards[index];
    const pending = card.id === null;
    const label = pending ? `${card.title} (adding…)` : `#${card.id} ${card.title} · ${card.done}/${card.total}`;
    const btn = h("button", {
      testid: "card",
      text: label,
      cls: `card${selected === card ? " selected" : ""}`,
      attrs: { type: "button" },
      disabled: pending,
      onClick: () => select(card),
    });
    const moves: HTMLElement[] = [];
    if (!pending) {
      const ci = COLUMNS.indexOf(col);
      if (ci > 0) moves.push(moveButton(card, "left", COLUMNS[ci - 1]));
      if (ci < COLUMNS.length - 1) moves.push(moveButton(card, "right", COLUMNS[ci + 1]));
      const above = lane.cards[index - 1];
      if (above && above.id !== null) moves.push(moveButton(card, "up", col));
      const below = lane.cards[index + 1];
      if (below && below.id !== null) moves.push(moveButton(card, "down", col));
    }
    return h("li", { cls: "card-row", children: [btn, h("span", { cls: "moves", children: moves })] });
  }

  function renderLane(col: Column): void {
    const lane = lanes[col];
    const ui = laneUi[col];
    ui.head.textContent = lane.status === "ok" ? `${NAMES[col]} (${lane.cards.length})` : NAMES[col];
    if (lane.status === "loading") {
      ui.body.replaceChildren(h("p", { cls: "muted", text: "loading" }));
    } else if (lane.status === "error") {
      ui.body.replaceChildren(
        h("p", { cls: "error", text: `error: ${lane.error}` }),
        h("button", { testid: `retry-${col}`, text: "retry", attrs: { type: "button" }, onClick: () => load(col) }),
      );
    } else {
      ui.body.replaceChildren(h("ul", { cls: "cards", children: lane.cards.map((_, i) => cardRow(col, i)) }));
    }
  }

  function itemRow(item: Item): HTMLElement {
    const text = item.id === null ? `[ ] ${item.text} (adding…)` : `${item.done ? "[x]" : "[ ]"} ${item.text}`;
    const label = h("span", { testid: "item", text });
    if (item.id === null) return h("li", { cls: "item", children: [label] });
    const btn = h("button", {
      testid: "toggle",
      text: "toggle",
      attrs: { type: "button" },
      onClick: () => toggleAction(item),
    });
    return h("li", { cls: "item", children: [label, btn] });
  }

  function renderChecklist(card: Card): void {
    if (checklist.status === "loading") {
      checklistEl.replaceChildren(h("p", { cls: "muted", text: "loading checklist" }));
    } else if (checklist.status === "error") {
      checklistEl.replaceChildren(
        h("p", { cls: "error", text: `checklist error: ${checklist.error}` }),
        h("button", {
          text: "retry",
          attrs: { type: "button" },
          onClick: () => loadChecklist(card),
        }),
      );
    } else {
      checklistEl.replaceChildren(h("ul", { cls: "items", children: checklist.items.map(itemRow) }));
    }
  }

  function renderDetail(): void {
    const card = selected;
    const target: HTMLElement = card ? selectedBox : emptyEl;
    if (detailEl.firstChild !== target) detailEl.replaceChildren(target);
    if (!card) return;
    const lane = laneOf(card);
    titleEl.textContent = `#${card.id} ${card.title}`;
    columnEl.textContent = lane ? `in ${NAMES[lane]}` : "";
    renameErrorEl.textContent = renameError;
    itemErrorEl.textContent = itemError;
    renderChecklist(card);
    const loaded = checklist.status === "ok";
    const done = checklist.items.filter((i) => i.done).length;
    progressEl.textContent = loaded ? `${done}/${checklist.items.length} done` : "";
    addItemBtn.toggleAttribute("disabled", !loaded);
  }

  function render(): void {
    if (!alive) return;
    for (const col of COLUMNS) renderLane(col);
    addBtn.toggleAttribute("disabled", lanes.todo.status !== "ok");
    addErrorEl.textContent = addError;
    moveErrorEl.textContent = moveError;
    archiveErrorEl.textContent = archiveError;
    renderDetail();
  }

  return {
    element,
    start() {
      for (const col of COLUMNS) load(col);
    },
    dispose() {
      alive = false;
    },
  };
}

function createArchivePage(): Page {
  let alive = true;
  let status: Status = "loading";
  let error = "";
  let rows: Archived[] = [];
  let restoreError = "";

  const listEl = h("div", { testid: "archived" });
  const restoreErrorEl = h("p", { testid: "restore-error", cls: "error" });
  const element = h("section", {
    children: [h("h2", { text: "Archive" }), listEl, restoreErrorEl],
  });

  function restore(row: Archived): void {
    const at = rows.indexOf(row);
    if (at < 0) return;
    rows.splice(at, 1);
    restoreError = "";
    render();
    restoreCard(row.id).then(
      () => {},
      (e: unknown) => {
        if (!alive) return;
        rows.splice(Math.min(at, rows.length), 0, row);
        restoreError = `restore error: ${msg(e)}`;
        render();
      },
    );
  }

  function rowEl(row: Archived): HTMLElement {
    const label = h("span", { testid: "archived-card", text: `#${row.id} ${row.title}` });
    const btn = h("button", {
      testid: "restore",
      text: "restore",
      attrs: { type: "button" },
      onClick: () => restore(row),
    });
    return h("li", { cls: "archived-row", children: [label, btn] });
  }

  function render(): void {
    if (!alive) return;
    restoreErrorEl.textContent = restoreError;
    if (status === "loading") {
      listEl.replaceChildren(h("p", { cls: "muted", text: "loading archive" }));
    } else if (status === "error") {
      listEl.replaceChildren(
        h("p", { cls: "error", text: `archive error: ${error}` }),
        h("button", { testid: "retry-archive", text: "retry", attrs: { type: "button" }, onClick: load }),
      );
    } else if (rows.length === 0) {
      listEl.replaceChildren(h("p", { cls: "muted", text: "Nothing archived." }));
    } else {
      listEl.replaceChildren(h("ul", { cls: "archived-list", children: rows.map(rowEl) }));
    }
  }

  function load(): void {
    status = "loading";
    error = "";
    render();
    fetchArchived().then(
      (list) => {
        if (!alive) return;
        rows = list.map((r) => ({ id: r.id, title: r.title }));
        status = "ok";
        render();
      },
      (e: unknown) => {
        if (!alive) return;
        status = "error";
        error = msg(e);
        render();
      },
    );
  }

  return {
    element,
    start: load,
    dispose() {
      alive = false;
    },
  };
}

function markCurrent(tab: HTMLElement, on: boolean): void {
  if (on) tab.setAttribute("aria-current", "page");
  else tab.removeAttribute("aria-current");
}

export default function mount(root: HTMLElement): void {
  injectStyle();
  root.classList.add("sprint");

  const boardTab = h("button", { testid: "tab-board", cls: "tab", text: "Board", attrs: { type: "button" } });
  const archiveTab = h("button", { testid: "tab-archive", cls: "tab", text: "Archive", attrs: { type: "button" } });
  const host = h("div");
  let shown: "board" | "archive" | null = null;
  let page: Page | null = null;

  function show(name: "board" | "archive"): void {
    if (shown === name) return;
    page?.dispose();
    shown = name;
    page = name === "board" ? createBoardPage() : createArchivePage();
    host.replaceChildren(page.element);
    markCurrent(boardTab, name === "board");
    markCurrent(archiveTab, name === "archive");
    page.start();
  }

  boardTab.addEventListener("click", () => show("board"));
  archiveTab.addEventListener("click", () => show("archive"));

  root.replaceChildren(h("nav", { cls: "tabs", children: [boardTab, archiveTab] }), host);
  show("board");
}
