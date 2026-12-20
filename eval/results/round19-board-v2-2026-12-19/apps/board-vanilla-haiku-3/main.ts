// Sprint board: two pages behind a row of tabs. Vanilla TypeScript, no framework.
import {
  fetchCards, moveCard, renameCard, addCard, archiveCard,
  fetchChecklist, toggleItem, addItem, fetchArchived, restoreCard,
} from "./api.js";
import type { Column, Card as ApiCard, Item as ApiItem, Archived } from "./api.js";

type Status = "loading" | "ok" | "error";

/** a card on the board; `id` is null while the server has not yet answered its add */
interface BoardCard {
  id: number | null;
  title: string;
  done: number;
  total: number;
  column: Column;
}

/** a checklist row; `id` is null while the server has not yet answered its add */
interface ItemRow {
  id: number | null;
  text: string;
  done: boolean;
}

/** the selected card, with its checklist */
interface Selection {
  card: BoardCard;
  checklist: Status;
  checklistError: string;
  items: ItemRow[];
  renameError: string;
  itemError: string;
}

interface ColumnState {
  status: Status;
  cards: BoardCard[];
  error: string;
}

interface BoardState {
  cols: Record<Column, ColumnState>;
  sel: Selection | null;
  moveError: string;
  addError: string;
  archiveError: string;
}

interface DetailRefs {
  head: HTMLElement;
  where: HTMLElement;
  renameErr: HTMLElement;
  checklist: HTMLElement;
  progress: HTMLElement;
  itemErr: HTMLElement;
  itemInput: HTMLInputElement;
  addItemBtn: HTMLButtonElement;
}

interface ArchiveState {
  status: Status;
  error: string;
  rows: Archived[];
  restoreError: string;
}

const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
const NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

const STYLE = `
:root {
  --bg: #f6f7f9; --panel: #ffffff; --ink: #1d2330; --muted: #5b6475; --line: #d9dee7;
  --accent: #2456d6; --danger: #b42318; --disabled: #9aa3b2;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #12151c; --panel: #1c2130; --ink: #e8ecf3; --muted: #a3adbf; --line: #2e3646;
    --accent: #7ea2ff; --danger: #ff8a80; --disabled: #5f6a7d;
  }
}
:root[data-theme="dark"] {
  --bg: #12151c; --panel: #1c2130; --ink: #e8ecf3; --muted: #a3adbf; --line: #2e3646;
  --accent: #7ea2ff; --danger: #ff8a80; --disabled: #5f6a7d;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.4 system-ui, sans-serif; }
.tabs { display: flex; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--line); background: var(--panel); position: sticky; top: 0; }
.tabs button { padding: 8px 14px; border: 1px solid var(--line); border-radius: 8px; background: transparent; color: var(--ink); cursor: pointer; font: inherit; }
.tabs button.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.page { padding: 16px; max-width: 1200px; margin: 0 auto; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.column { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 12px; min-width: 0; }
.column h2 { font-size: 16px; margin: 0 0 8px; }
.list { display: flex; flex-direction: column; gap: 6px; }
.row { display: flex; gap: 4px; align-items: center; flex-wrap: wrap; }
.card { flex: 1 1 auto; text-align: left; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--ink); cursor: pointer; font: inherit; min-width: 0; overflow-wrap: anywhere; }
.card.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent) inset; }
.card.pending { cursor: default; color: var(--muted); }
.row button:not(.card) { padding: 4px 8px; font: 13px system-ui, sans-serif; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: var(--ink); cursor: pointer; }
button:disabled, input:disabled { color: var(--disabled); cursor: not-allowed; }
.add, .field { display: flex; gap: 6px; margin-top: 8px; }
input[type="text"] { flex: 1 1 auto; min-width: 0; padding: 7px 9px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--ink); font: inherit; }
.add button, .field button, .detail > button { padding: 7px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: var(--ink); cursor: pointer; font: inherit; }
.detail { margin-top: 12px; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 14px; }
.detail h2 { font-size: 18px; margin: 0 0 4px; overflow-wrap: anywhere; }
.where, .status { color: var(--muted); margin: 0 0 8px; }
.items { list-style: none; padding: 0; margin: 0 0 8px; display: flex; flex-direction: column; gap: 6px; }
.items li { display: flex; gap: 6px; align-items: center; }
.items span { flex: 1 1 auto; }
.error { color: var(--danger); margin: 6px 0; }
.archived .row span { flex: 1 1 auto; }
@media (max-width: 800px) { .columns { grid-template-columns: 1fr; } }
`;

const errText = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === "object" && e !== null && "message" in e ? String(e.message) : String(e);

// Call an API function; a synchronous throw becomes a rejection, like the promise it should return.
const attempt = <T>(fn: () => Promise<T>): Promise<T> => new Promise<T>(resolve => resolve(fn()));

type Props = Record<string, string | boolean | (() => void) | null | undefined>;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: (Node | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === false || value === undefined || value === null) continue;
    if (key === "text") node.textContent = String(value);
    else if (key === "testid") node.dataset.testid = String(value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, String(value));
  }
  for (const child of children) if (child) node.append(child);
  return node;
}

/** what the two pages share: the page element, and a count of opens so late answers can be ignored */
interface Shell {
  page: HTMLElement;
  session: { n: number };
}

function openBoard(shell: Shell): void {
  const me = ++shell.session.n;
  const live = (): boolean => me === shell.session.n;
  const cols = {} as Record<Column, ColumnState>;
  for (const c of COLUMNS) cols[c] = { status: "loading", cards: [], error: "" };
  const board: BoardState = { cols, sel: null, moveError: "", addError: "", archiveError: "" };

  const headEls = {} as Record<Column, HTMLElement>;
  const listEls = {} as Record<Column, HTMLElement>;
  const newCardInput = el("input", { testid: "new-card", type: "text", "aria-label": "New card title", disabled: true });
  const addCardBtn = el("button", { testid: "add-card", type: "button", text: "Add", disabled: true, onclick: () => addCardClick() });
  const moveErrEl = el("p", { testid: "move-error", class: "error", role: "alert" });
  const addErrEl = el("p", { testid: "add-error", class: "error", role: "alert" });
  const archiveErrEl = el("p", { testid: "archive-error", class: "error", role: "alert" });
  const detailEl = el("section", { testid: "detail", class: "detail" });
  let detailFor: Selection | null | undefined = undefined;   // the selection the detail was last built for
  let dref: DetailRefs | null = null;                        // the detail's elements for that selection

  const columnEls = COLUMNS.map(c => {
    headEls[c] = el("h2", { testid: `head-${c}` });
    listEls[c] = el("div", { testid: `col-${c}`, class: "list" });
    const parts: Node[] = [headEls[c], listEls[c]];
    if (c === "todo") parts.push(el("div", { class: "add" }, newCardInput, addCardBtn), addErrEl);
    return el("section", { class: "column" }, ...parts);
  });
  shell.page.replaceChildren(
    el("div", { class: "board" }, el("div", { class: "columns" }, ...columnEls), moveErrEl, archiveErrEl),
    detailEl,
  );

  const cardsOf = (c: Column): BoardCard[] => board.cols[c].cards;
  const detach = (card: BoardCard): void => {
    const list = cardsOf(card.column);
    const i = list.indexOf(card);
    if (i >= 0) list.splice(i, 1);
  };
  const attach = (c: Column, index: number, card: BoardCard): void => {
    const list = cardsOf(c);
    list.splice(Math.min(index, list.length), 0, card);
    card.column = c;
  };

  function renderColumn(c: Column): void {
    const col = board.cols[c];
    headEls[c].textContent = col.status === "ok" ? `${NAME[c]} (${col.cards.length})` : NAME[c];
    const nodes: Node[] = [];
    if (col.status === "loading") nodes.push(el("p", { testid: "loading", text: "loading" }));
    if (col.status === "error") {
      nodes.push(
        el("p", { class: "error", role: "alert", text: `error: ${col.error}` }),
        el("button", { testid: `retry-${c}`, type: "button", text: "Retry", onclick: () => loadColumn(c) }),
      );
    }
    for (const card of col.cards) nodes.push(cardRow(card));
    listEls[c].replaceChildren(...nodes);
  }

  function cardRow(card: BoardCard): HTMLElement {
    if (card.id === null) {
      return el("div", { class: "row" }, el("div", { testid: "card", class: "card pending", text: `${card.title} (adding…)` }));
    }
    const selected = board.sel !== null && board.sel.card === card;
    const body = el("button", {
      testid: "card",
      type: "button",
      class: selected ? "card selected" : "card",
      text: `#${card.id} ${card.title} · ${card.done}/${card.total}`,
      onclick: () => selectCard(card),
    });
    return el("div", { class: "row" }, body, ...moveButtons(card));
  }

  function moveButtons(card: BoardCard): HTMLButtonElement[] {
    const list = cardsOf(card.column);
    const ci = COLUMNS.indexOf(card.column);
    const i = list.indexOf(card);
    const doingFull = cardsOf("doing").length >= WIP_LIMIT;
    const buttons: HTMLButtonElement[] = [];
    const add = (dir: "left" | "right" | "up" | "down", target: Column): void => {
      buttons.push(el("button", {
        type: "button",
        testid: dir,
        text: dir,
        disabled: target === "doing" && card.column !== "doing" && doingFull,
        onclick: () => moveDir(card, dir),
      }));
    };
    if (ci > 0) add("left", COLUMNS[ci - 1]);
    if (ci < COLUMNS.length - 1) add("right", COLUMNS[ci + 1]);
    if (i > 0) add("up", card.column);
    if (i < list.length - 1) add("down", card.column);
    return buttons;
  }

  function moveDir(card: BoardCard, dir: "left" | "right" | "up" | "down"): void {
    const id = card.id;
    if (id === null) return;
    const fromCol = card.column;
    const fromIdx = cardsOf(fromCol).indexOf(card);
    let toCol: Column = fromCol;
    let toIdx: number;
    if (dir === "up") toIdx = fromIdx - 1;
    else if (dir === "down") toIdx = fromIdx + 1;
    else {
      toCol = COLUMNS[COLUMNS.indexOf(fromCol) + (dir === "right" ? 1 : -1)];
      toIdx = cardsOf(toCol).length;   // bottom of the next column over
    }
    board.moveError = "";
    detach(card);
    attach(toCol, toIdx, card);
    renderAll();
    attempt(() => moveCard(id, toCol, toIdx)).then(() => {}, (e: unknown) => {
      if (!live()) return;
      detach(card);
      attach(fromCol, fromIdx, card);
      board.moveError = `move error: ${errText(e)}`;
      renderAll();
    });
  }

  function addCardClick(): void {
    const title = newCardInput.value.trim();
    if (!title || board.cols.todo.status !== "ok") return;
    board.addError = "";
    newCardInput.value = "";
    const card: BoardCard = { id: null, title, done: 0, total: 0, column: "todo" };
    attach("todo", cardsOf("todo").length, card);
    renderAll();
    attempt(() => addCard("todo", title)).then(res => {
      if (!live()) return;
      card.id = res.id;
      renderAll();
    }, (e: unknown) => {
      if (!live()) return;
      detach(card);
      board.addError = `add error: ${errText(e)}`;
      renderAll();
    });
  }

  function selectCard(card: BoardCard): void {
    const id = card.id;
    if (id === null) return;
    const sel: Selection = { card, checklist: "loading", checklistError: "", items: [], renameError: "", itemError: "" };
    board.sel = sel;
    renderAll();
    attempt(() => fetchChecklist(id)).then((items: ApiItem[]) => {
      if (!live()) return;
      sel.checklist = "ok";
      sel.items = items.map(({ id: itemId, text, done }) => ({ id: itemId, text, done }));
      if (board.sel === sel) renderAll();
    }, (e: unknown) => {
      if (!live()) return;
      sel.checklist = "error";
      sel.checklistError = errText(e);
      if (board.sel === sel) renderAll();
    });
  }

  function renameClick(sel: Selection, input: HTMLInputElement): void {
    const title = input.value.trim();
    const id = sel.card.id;
    if (!title || id === null) return;
    const card = sel.card;
    const previous = card.title;
    sel.renameError = "";
    card.title = title;
    renderAll();
    attempt(() => renameCard(id, title)).then(() => {}, (e: unknown) => {
      if (!live()) return;
      card.title = previous;
      sel.renameError = `rename error: ${errText(e)}`;
      renderAll();
    });
  }

  function archiveClick(sel: Selection): void {
    const card = sel.card;
    const id = card.id;
    if (id === null) return;
    const col = card.column;
    const index = cardsOf(col).indexOf(card);
    board.archiveError = "";
    detach(card);
    board.sel = null;
    renderAll();
    attempt(() => archiveCard(id)).then(() => {}, (e: unknown) => {
      if (!live()) return;
      attach(col, index, card);
      board.archiveError = `archive error: ${errText(e)}`;
      renderAll();
    });
  }

  function addItemClick(sel: Selection, input: HTMLInputElement): void {
    const text = input.value.trim();
    const card = sel.card;
    const id = card.id;
    if (!text || id === null || sel.checklist !== "ok") return;
    sel.itemError = "";
    input.value = "";
    const item: ItemRow = { id: null, text, done: false };
    sel.items.push(item);
    card.total += 1;
    renderAll();
    attempt(() => addItem(id, text)).then(res => {
      if (!live()) return;
      item.id = res.id;
      renderAll();
    }, (e: unknown) => {
      if (!live()) return;
      const at = sel.items.indexOf(item);
      if (at >= 0) sel.items.splice(at, 1);
      card.total -= 1;
      sel.itemError = `item error: ${errText(e)}`;
      renderAll();
    });
  }

  function toggleClick(sel: Selection, item: ItemRow): void {
    const card = sel.card;
    const cardId = card.id;
    const itemId = item.id;
    if (cardId === null || itemId === null) return;
    const was = item.done;
    const now = !was;
    sel.itemError = "";
    item.done = now;
    card.done += now ? 1 : -1;
    renderAll();
    attempt(() => toggleItem(cardId, itemId, now)).then(() => {}, (e: unknown) => {
      if (!live()) return;
      item.done = was;
      card.done += was ? 1 : -1;
      sel.itemError = `item error: ${errText(e)}`;
      renderAll();
    });
  }

  function renderDetail(): void {
    const sel = board.sel;
    if (sel !== detailFor) {
      detailFor = sel;
      buildDetail(sel);
    }
    if (sel && dref) updateDetail(sel, dref);
  }

  // The detail's controls are built once per selection, so typed text survives re-renders.
  function buildDetail(sel: Selection | null): void {
    if (!sel) {
      dref = null;
      detailEl.replaceChildren(el("p", { text: "select a card" }));
      return;
    }
    const titleInput = el("input", { testid: "title-input", type: "text", "aria-label": "Card title" });
    const itemInput = el("input", { testid: "item-input", type: "text", "aria-label": "New checklist item" });
    const addItemBtn = el("button", { testid: "add-item", type: "button", text: "Add", onclick: () => addItemClick(sel, itemInput) });
    const refs: DetailRefs = {
      head: el("h2", { testid: "detail-title" }),
      where: el("p", { class: "where" }),
      renameErr: el("p", { testid: "rename-error", class: "error", role: "alert" }),
      checklist: el("div", { testid: "checklist" }),
      progress: el("p", { testid: "progress" }),
      itemErr: el("p", { testid: "item-error", class: "error", role: "alert" }),
      itemInput,
      addItemBtn,
    };
    dref = refs;
    detailEl.replaceChildren(
      refs.head,
      refs.where,
      el("div", { class: "field" },
        titleInput,
        el("button", { testid: "rename", type: "button", text: "rename", onclick: () => renameClick(sel, titleInput) })),
      refs.renameErr,
      el("button", { testid: "archive", type: "button", text: "archive", onclick: () => archiveClick(sel) }),
      refs.checklist,
      refs.progress,
      el("div", { class: "field" }, itemInput, addItemBtn),
      refs.itemErr,
    );
  }

  function updateDetail(sel: Selection, d: DetailRefs): void {
    const card = sel.card;
    d.head.textContent = `#${card.id} ${card.title}`;
    d.where.textContent = `in ${NAME[card.column]}`;
    d.renameErr.textContent = sel.renameError;
    d.itemErr.textContent = sel.itemError;
    const ready = sel.checklist === "ok";
    d.itemInput.disabled = !ready;
    d.addItemBtn.disabled = !ready;
    d.progress.textContent = ready ? `${sel.items.filter(i => i.done).length}/${sel.items.length} done` : "";
    let nodes: Node[];
    if (sel.checklist === "loading") nodes = [el("p", { text: "loading checklist" })];
    else if (sel.checklist === "error") nodes = [el("p", { class: "error", role: "alert", text: `checklist error: ${sel.checklistError}` })];
    else nodes = [el("ul", { class: "items" }, ...sel.items.map(item => itemRow(sel, item)))];
    d.checklist.replaceChildren(...nodes);
  }

  function itemRow(sel: Selection, item: ItemRow): HTMLElement {
    const label = `${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`;
    return el("li", { class: "row" },
      el("span", { testid: "item", text: label }),
      item.id === null ? null : el("button", { testid: "toggle", type: "button", text: "toggle", onclick: () => toggleClick(sel, item) }));
  }

  function renderAll(): void {
    for (const c of COLUMNS) renderColumn(c);
    moveErrEl.textContent = board.moveError;
    addErrEl.textContent = board.addError;
    archiveErrEl.textContent = board.archiveError;
    const todoReady = board.cols.todo.status === "ok";
    newCardInput.disabled = !todoReady;
    addCardBtn.disabled = !todoReady;
    renderDetail();
  }

  function loadColumn(c: Column): void {
    const col = board.cols[c];
    col.status = "loading";
    col.error = "";
    renderAll();
    attempt(() => fetchCards(c)).then((cards: ApiCard[]) => {
      if (!live()) return;
      col.cards = cards.map(card => ({ id: card.id, title: card.title, done: card.done, total: card.total, column: c }));
      col.status = "ok";
      renderAll();
    }, (e: unknown) => {
      if (!live()) return;
      col.status = "error";
      col.error = errText(e);
      renderAll();
    });
  }

  for (const c of COLUMNS) loadColumn(c);
}

function openArchive(shell: Shell): void {
  const me = ++shell.session.n;
  const live = (): boolean => me === shell.session.n;
  const state: ArchiveState = { status: "loading", error: "", rows: [], restoreError: "" };
  const statusEl = el("p", { class: "status", role: "status" });
  const listEl = el("div", { class: "list" });
  const restoreErrEl = el("p", { testid: "restore-error", class: "error", role: "alert" });
  shell.page.replaceChildren(
    el("section", { testid: "archived", class: "archived" }, statusEl, listEl),
    restoreErrEl,
  );

  function render(): void {
    statusEl.textContent = state.status === "loading" ? "loading archive"
      : state.status === "error" ? `archive error: ${state.error}` : "";
    listEl.replaceChildren(...state.rows.map(row => el("div", { class: "row" },
      el("span", { testid: "archived-card", text: `#${row.id} ${row.title}` }),
      el("button", { testid: "restore", type: "button", text: "restore", onclick: () => restoreClick(row) }))));
    restoreErrEl.textContent = state.restoreError;
  }

  function restoreClick(row: Archived): void {
    const at = state.rows.indexOf(row);
    state.restoreError = "";
    state.rows.splice(at, 1);
    render();
    attempt(() => restoreCard(row.id)).then(() => {}, (e: unknown) => {
      if (!live()) return;
      state.rows.splice(Math.min(at, state.rows.length), 0, row);
      state.restoreError = `restore error: ${errText(e)}`;
      render();
    });
  }

  render();
  attempt(() => fetchArchived()).then((list: Archived[]) => {
    if (!live()) return;
    state.rows = list.map(({ id, title }) => ({ id, title }));
    state.status = "ok";
    render();
  }, (e: unknown) => {
    if (!live()) return;
    state.status = "error";
    state.error = errText(e);
    render();
  });
}

/** mounts the sprint board into `container` */
export default function mount(container: HTMLElement): void {
  if (!document.getElementById("sprint-board-style")) document.head.append(el("style", { id: "sprint-board-style", text: STYLE }));
  const shell: Shell = { page: el("main", { class: "page" }), session: { n: 0 } };
  const tabBoard = el("button", { type: "button", testid: "tab-board", text: "Board", onclick: () => showPage("board") });
  const tabArchive = el("button", { type: "button", testid: "tab-archive", text: "Archive", onclick: () => showPage("archive") });
  const showPage = (name: "board" | "archive"): void => {
    tabBoard.classList.toggle("active", name === "board");
    tabArchive.classList.toggle("active", name === "archive");
    if (name === "archive") openArchive(shell);
    else openBoard(shell);
  };
  container.replaceChildren(el("header", { class: "tabs" }, tabBoard, tabArchive), shell.page);
  showPage("board");
}
