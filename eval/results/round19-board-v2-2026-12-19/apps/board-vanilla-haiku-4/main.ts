import {
  fetchCards, moveCard, renameCard, addCard, archiveCard,
  fetchChecklist, toggleItem, addItem, fetchArchived, restoreCard,
} from "./api.js";
import type { Column, Card, Item, Archived } from "./api.js";

const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type Status = "loading" | "ok" | "error";

/** a card on the board; `id` is null and `pending` true while its add is unanswered */
interface UiCard {
  id: number | null;
  title: string;
  done: number;
  total: number;
  pending: boolean;
  /** archived on the server side of the UI: a late answer must not put it back */
  gone?: boolean;
}

interface UiItem {
  id: number | null;
  text: string;
  done: boolean;
  pending: boolean;
}

interface Checklist {
  status: Status;
  error: string | null;
  items: UiItem[];
}

interface ColState {
  status: Status;
  error: string | null;
  cards: UiCard[];
}

interface Note {
  cardId: number;
  msg: string;
}

type Child = Node | string | null | undefined | false;

const msgOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Tiny element helper. Text is always set with textContent, never as HTML.
 * Props with a false, null or undefined value are skipped.
 */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...kids: Child[]
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") n.className = String(v);
    else if (k === "onclick") n.addEventListener("click", v as EventListener);
    else if (k === "disabled") n.setAttribute("disabled", "");
    else n.setAttribute(k, v === true ? "" : String(v));
  }
  for (const k of kids) if (k !== null && k !== undefined && k !== false) n.append(k);
  return n;
}

// ---------------------------------------------------------------- tabs

const STYLE = `
  :root { color-scheme: light dark; --bg: #f6f7f9; --fg: #1d1f23; --muted: #6b7280; --line: #d8dce3;
    --card: #ffffff; --accent: #2563eb; --err: #b91c1c; --sel: #dbeafe; }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) { --bg: #15171c; --fg: #e6e8ec; --muted: #9aa3b2; --line: #2c313b;
      --card: #1d212a; --accent: #60a5fa; --err: #f87171; --sel: #1e3a5f; }
  }
  :root[data-theme="dark"] { --bg: #15171c; --fg: #e6e8ec; --muted: #9aa3b2; --line: #2c313b;
    --card: #1d212a; --accent: #60a5fa; --err: #f87171; --sel: #1e3a5f; }
  body { background: var(--bg); color: var(--fg); font: 15px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
  .sb-app { padding: 0 16px 24px; }
  .sb-app header { padding: 12px 0; }
  .sb-app .tabs { display: flex; gap: 8px; flex-wrap: wrap; }
  .sb-app button { font: inherit; color: var(--fg); background: var(--card); border: 1px solid var(--line);
    border-radius: 6px; padding: 6px 10px; cursor: pointer; }
  .sb-app .tabs button[aria-selected="true"] { border-color: var(--accent); color: var(--accent); }
  .sb-app button:disabled { opacity: 0.45; cursor: default; }
  .sb-app input { font: inherit; color: var(--fg); background: var(--card); border: 1px solid var(--line);
    border-radius: 6px; padding: 6px 8px; min-width: 0; flex: 1 1 140px; }
  .sb-app .layout { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
  .sb-app .board { display: flex; gap: 12px; flex: 3 1 480px; overflow-x: auto; min-width: 0; align-items: flex-start; }
  .sb-app .col { flex: 1 0 150px; background: var(--card); border: 1px solid var(--line); border-radius: 8px;
    padding: 10px; min-width: 0; }
  .sb-app .col h2 { font-size: 16px; margin: 0 0 8px; }
  .sb-app .cards { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .sb-app .row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .sb-app .card { flex: 1 1 140px; border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px;
    cursor: pointer; background: var(--bg); overflow-wrap: anywhere; }
  .sb-app .card.selected { border-color: var(--accent); background: var(--sel); }
  .sb-app .card.pending { cursor: default; opacity: 0.7; }
  .sb-app .moves { display: inline-flex; gap: 4px; }
  .sb-app .moves button { padding: 2px 6px; }
  .sb-app .add { display: flex; gap: 6px; margin-top: 10px; flex-wrap: wrap; }
  .sb-app .detail { flex: 1 1 260px; max-width: 420px; background: var(--card); border: 1px solid var(--line);
    border-radius: 8px; padding: 12px; min-width: 0; }
  .sb-app .sel-title { font-size: 17px; margin: 0 0 4px; overflow-wrap: anywhere; }
  .sb-app .form { display: flex; gap: 6px; margin: 8px 0; flex-wrap: wrap; }
  .sb-app .checklist { margin: 8px 0; }
  .sb-app .item-row { display: flex; align-items: center; gap: 8px; padding: 3px 0; }
  .sb-app .item-row span { flex: 1 1 auto; overflow-wrap: anywhere; }
  .sb-app .muted { color: var(--muted); }
  .sb-app .err { color: var(--err); margin: 6px 0; overflow-wrap: anywhere; }
  .sb-app .msgs { margin: 8px 0; }
  .sb-app .msgs:empty { display: none; }
  .sb-app .archived { display: flex; flex-direction: column; gap: 8px; max-width: 520px; }
  .sb-app .archived .row { justify-content: space-between; }
  @media (max-width: 600px) { .sb-app .detail { max-width: none; } }
`;

/** the app's look, added once to the page head */
function injectStyle(): void {
  if (document.getElementById("sb-style")) return;
  document.head.append(el("style", { id: "sb-style" }, STYLE));
}

/** mounts the sprint board into `root`, replacing what it holds */
export default function mount(root: HTMLElement): void {
  injectStyle();
  const tabBoard = el("button", { type: "button", "data-testid": "tab-board" }, "Board");
  const tabArchive = el("button", { type: "button", "data-testid": "tab-archive" }, "Archive");
  const page = el("main", { class: "page" });
  const app = el("div", { class: "sb-app" }, el("header", {}, el("nav", { class: "tabs" }, tabBoard, tabArchive)), page);
  root.replaceChildren(app);

  let openTab: "board" | "archive" | null = null;
  /** bumped on every tab switch: a page's async work checks it and does nothing once the page is gone */
  let epoch = 0;

  function openPage(tab: "board" | "archive"): void {
    if (tab === openTab) return;
    openTab = tab;
    const my = ++epoch;
    const alive = (): boolean => my === epoch;
    page.replaceChildren();
    tabBoard.setAttribute("aria-selected", String(tab === "board"));
    tabArchive.setAttribute("aria-selected", String(tab === "archive"));
    if (tab === "board") mountBoard(page, alive);
    else mountArchive(page, alive);
  }
  tabBoard.addEventListener("click", () => openPage("board"));
  tabArchive.addEventListener("click", () => openPage("archive"));
  openPage("board");
}

// ---------------------------------------------------------------- board page

/**
 * The board page. Its DOM is built once; render() updates it, so typed text in the
 * inputs survives every re-render.
 */
function mountBoard(root: HTMLElement, alive: () => boolean): void {
  const cols = {} as Record<Column, ColState>;
  for (const c of COLUMNS) cols[c] = { status: "loading", error: null, cards: [] };
  let selectedId: number | null = null;
  let moveError: string | null = null;
  let addError: string | null = null;
  let archiveError: string | null = null;
  let renameErr: Note | null = null;
  let itemErr: Note | null = null;
  /** card id -> its checklist */
  const checklists = new Map<number, Checklist>();

  // ---- skeleton
  const msgs = el("div", { class: "msgs" });
  const colEls = {} as Record<Column, { head: HTMLElement; status: HTMLElement; list: HTMLElement }>;
  let newInput: HTMLInputElement | null = null;
  const board = el("div", { class: "board" });
  for (const c of COLUMNS) {
    const head = el("h2", { "data-testid": `head-${c}` });
    const status = el("div", { class: "status" });
    const list = el("ul", { class: "cards" });
    const kids: Child[] = [head, status, list];
    if (c === "todo") {
      const input = el("input", { "data-testid": "new-card", "aria-label": "New card title", placeholder: "Card title" });
      input.addEventListener("keydown", e => { if (e.key === "Enter") addNew(); });
      newInput = input;
      const addBtn = el("button", { "data-testid": "add-card", type: "button", onclick: () => addNew() }, "Add");
      kids.push(el("div", { class: "add" }, input, addBtn));
    }
    colEls[c] = { head, status, list };
    board.append(el("section", { "data-testid": `col-${c}`, class: "col" }, ...kids));
  }

  const titleInput = el("input", { "data-testid": "title-input", "aria-label": "New title" });
  titleInput.addEventListener("keydown", e => { if (e.key === "Enter") rename(); });
  const renameBtn = el("button", { "data-testid": "rename", type: "button", onclick: () => rename() }, "Rename");
  const archiveBtn = el("button", { "data-testid": "archive", type: "button", onclick: () => archive() }, "Archive");
  const itemInput = el("input", { "data-testid": "item-input", "aria-label": "New checklist item" });
  itemInput.addEventListener("keydown", e => { if (e.key === "Enter") submitItem(); });
  const addItemBtn = el("button", { "data-testid": "add-item", type: "button", onclick: () => submitItem() }, "Add item");
  const headEl = el("h2", { class: "sel-title" });
  const colLine = el("p", { class: "muted" });
  const renameSlot = el("div");
  const clBox = el("div", { "data-testid": "checklist", class: "checklist" });
  const itemErrSlot = el("div");
  const body = el("div", { class: "sel" },
    headEl, colLine,
    el("div", { class: "form" }, titleInput, renameBtn),
    renameSlot,
    archiveBtn,
    clBox,
    el("div", { class: "form" }, itemInput, addItemBtn),
    itemErrSlot);
  const selEmpty = el("p", { class: "muted" }, "select a card");
  const detail = el("aside", { "data-testid": "detail", class: "detail" });
  root.append(msgs, el("div", { class: "layout" }, board, detail));

  // ---- lookups
  function locate(card: UiCard): { col: Column; index: number } | null {
    for (const c of COLUMNS) {
      const index = cols[c].cards.indexOf(card);
      if (index >= 0) return { col: c, index };
    }
    return null;
  }
  function detach(card: UiCard): { col: Column; index: number } | null {
    const loc = locate(card);
    if (loc) cols[loc.col].cards.splice(loc.index, 1);
    return loc;
  }
  function findCard(id: number): UiCard | null {
    for (const c of COLUMNS) {
      const card = cols[c].cards.find(x => x.id === id);
      if (card) return card;
    }
    return null;
  }
  function selectedCard(): UiCard | null {
    return selectedId === null ? null : findCard(selectedId);
  }

  // ---- rendering
  function render(): void {
    renderColumns();
    renderMessages();
    renderDetail();
  }

  function renderColumns(): void {
    for (const c of COLUMNS) {
      const col = cols[c];
      const ui = colEls[c];
      ui.head.textContent = col.status === "ok" ? `${NAMES[c]} (${col.cards.length})` : NAMES[c];
      ui.status.replaceChildren(...statusNodes(c));
      ui.list.replaceChildren(...col.cards.map((card, i) => cardRow(c, card, i)));
    }
  }

  function statusNodes(c: Column): HTMLElement[] {
    const col = cols[c];
    if (col.status === "loading") return [el("p", {}, "loading")];
    if (col.status === "error") {
      return [
        el("p", { class: "err" }, `error: ${col.error ?? ""}`),
        el("button", { "data-testid": `retry-${c}`, type: "button", onclick: () => loadColumn(c) }, "Retry"),
      ];
    }
    return [];
  }

  function cardRow(c: Column, card: UiCard, i: number): HTMLElement {
    const li = el("li", { class: "row" });
    if (card.pending) {
      li.append(el("div", { "data-testid": "card", class: "card pending" }, `${card.title} (adding…)`));
      return li;
    }
    li.append(el("div", {
      "data-testid": "card",
      class: card.id === selectedId ? "card selected" : "card",
      onclick: () => select(card.id as number),
    }, `#${card.id} ${card.title} · ${card.done}/${card.total}`));

    const moves = el("span", { class: "moves" });
    const ci = COLUMNS.indexOf(c);
    if (ci > 0) {
      const target = COLUMNS[ci - 1];
      moves.append(moveButton("left", "←", target, () => moveToEnd(card, target)));
    }
    if (ci < COLUMNS.length - 1) {
      const target = COLUMNS[ci + 1];
      moves.append(moveButton("right", "→", target, () => moveToEnd(card, target)));
    }
    const list = cols[c].cards;
    if (i > 0) {
      moves.append(moveButton("up", "↑", null, () => moveBy(card, -1), isPending(list[i - 1])));
    }
    if (i < list.length - 1) {
      moves.append(moveButton("down", "↓", null, () => moveBy(card, 1), isPending(list[i + 1])));
    }
    li.append(moves);
    return li;
  }

  function isPending(card: UiCard | undefined): boolean {
    return !!(card && card.pending);
  }

  /** a move button; moving into Doing is disabled while Doing holds WIP_LIMIT cards */
  function moveButton(
    name: string,
    label: string,
    target: Column | null,
    onclick: () => void,
    disabled = false,
  ): HTMLButtonElement {
    const full = target === "doing" && cols.doing.cards.length >= WIP_LIMIT;
    return el("button", {
      "data-testid": name, type: "button", title: name, disabled: disabled || full, onclick,
    }, label);
  }

  function renderMessages(): void {
    msgs.replaceChildren(
      ...(moveError ? [el("p", { "data-testid": "move-error", class: "err" }, moveError)] : []),
      ...(addError ? [el("p", { "data-testid": "add-error", class: "err" }, addError)] : []),
      ...(archiveError ? [el("p", { "data-testid": "archive-error", class: "err" }, archiveError)] : []),
    );
  }

  function renderDetail(): void {
    const card = selectedCard();
    if (!card) {
      detail.replaceChildren(selEmpty);
      return;
    }
    detail.replaceChildren(body);
    headEl.textContent = `#${card.id} ${card.title}`;
    const loc = locate(card);
    colLine.textContent = loc ? `in ${NAMES[loc.col]}` : "";
    renameSlot.replaceChildren(
      ...(renameErr && renameErr.cardId === card.id ? [el("p", { class: "err" }, renameErr.msg)] : []));
    itemErrSlot.replaceChildren(
      ...(itemErr && itemErr.cardId === card.id ? [el("p", { class: "err" }, itemErr.msg)] : []));

    const cl = card.id === null ? undefined : checklists.get(card.id);
    const nodes: Child[] = [];
    if (!cl || cl.status === "loading") nodes.push(el("p", {}, "loading checklist"));
    else if (cl.status === "error") nodes.push(el("p", { class: "err" }, `checklist error: ${cl.error ?? ""}`));
    if (cl) {
      for (const item of cl.items) nodes.push(itemRow(card, item));
      if (cl.status === "ok" || cl.items.length > 0) {
        const done = cl.items.filter(i => i.done).length;
        nodes.push(el("p", { "data-testid": "progress" }, `${done}/${cl.items.length} done`));
      }
    }
    clBox.replaceChildren(...nodes.filter((n): n is Node => n !== null && n !== undefined && n !== false));
  }

  function itemRow(card: UiCard, item: UiItem): HTMLElement {
    if (item.pending || card.id === null || item.id === null) {
      return el("div", { class: "item-row" },
        el("span", { "data-testid": "item" }, `[ ] ${item.text} (adding…)`));
    }
    const cardId = card.id;
    return el("div", { class: "item-row" },
      el("span", { "data-testid": "item" }, `${item.done ? "[x]" : "[ ]"} ${item.text}`),
      el("button", { "data-testid": "toggle", type: "button", onclick: () => flipItem(cardId, item) }, "toggle"));
  }

  // ---- loading

  function loadColumn(c: Column): void {
    const col = cols[c];
    col.status = "loading";
    col.error = null;
    render();
    fetchCards(c).then((list: Card[]) => {
      if (!alive()) return;
      // cards added here while the column was not loaded yet stay at the bottom
      const pendingAdds = col.cards.filter(x => x.pending);
      col.cards = [
        ...list.map(x => ({ id: x.id, title: x.title, done: x.done, total: x.total, pending: false })),
        ...pendingAdds,
      ];
      col.status = "ok";
      render();
    }, (e: unknown) => {
      if (!alive()) return;
      col.status = "error";
      col.error = msgOf(e);
      render();
    });
  }

  async function loadChecklist(id: number): Promise<void> {
    const old = checklists.get(id);
    const carried = old ? old.items.filter(i => i.pending) : [];
    const cl: Checklist = { status: "loading", error: null, items: carried };
    checklists.set(id, cl);
    render();
    try {
      const items: Item[] = await fetchChecklist(id);
      if (!alive() || checklists.get(id) !== cl) return;
      cl.items = [
        ...items.map(i => ({ id: i.id, text: i.text, done: i.done, pending: false })),
        ...cl.items,
      ];
      cl.status = "ok";
    } catch (e) {
      if (!alive() || checklists.get(id) !== cl) return;
      cl.status = "error";
      cl.error = msgOf(e);
    }
    render();
  }

  // ---- moves

  /** move a card to `toCol` at `toIdx`: shown at once, sent to the server, put back if declined */
  function move(card: UiCard, toCol: Column, toIdx: number): void {
    moveError = null;
    const from = detach(card);
    cols[toCol].cards.splice(toIdx, 0, card);
    render();
    moveCard(card.id as number, toCol, toIdx).then(undefined, (e: unknown) => {
      if (!alive()) return;
      detach(card);
      if (from && !card.gone) {
        cols[from.col].cards.splice(Math.min(from.index, cols[from.col].cards.length), 0, card);
      }
      moveError = `move error: ${msgOf(e)}`;
      render();
    });
  }

  /** left/right: to the bottom of the neighbouring column */
  function moveToEnd(card: UiCard, target: Column): void {
    move(card, target, cols[target].cards.length);
  }

  /** up/down: swap with the neighbour */
  function moveBy(card: UiCard, delta: number): void {
    const loc = locate(card);
    if (!loc) return;
    move(card, loc.col, loc.index + delta);
  }

  // ---- adding

  function addNew(): void {
    if (!newInput) return;
    const title = newInput.value.trim();
    if (!title) return;
    addError = null;
    newInput.value = "";
    const card: UiCard = { id: null, title, done: 0, total: 0, pending: true };
    cols.todo.cards.push(card);
    render();
    addCard("todo", title).then(res => {
      if (!alive()) return;
      card.id = res.id;
      card.pending = false;
      render();
    }, (e: unknown) => {
      if (!alive()) return;
      detach(card);
      addError = `add error: ${msgOf(e)}`;
      render();
    });
  }

  // ---- selection and detail

  function select(id: number): void {
    selectedId = id;
    renameErr = null;
    itemErr = null;
    titleInput.value = "";
    void loadChecklist(id);
    render();
  }

  function rename(): void {
    const card = selectedCard();
    const title = titleInput.value.trim();
    if (!card || card.pending || card.id === null || !title) return;
    renameErr = null;
    const prev = card.title;
    const id = card.id;
    card.title = title;
    render();
    renameCard(id, title).then(undefined, (e: unknown) => {
      if (!alive()) return;
      card.title = prev;
      if (selectedId === id) renameErr = { cardId: id, msg: `rename error: ${msgOf(e)}` };
      render();
    });
  }

  function archive(): void {
    const card = selectedCard();
    if (!card || card.pending || card.id === null) return;
    const id = card.id;
    archiveError = null;
    const loc = detach(card);
    card.gone = true;
    selectedId = null;
    renameErr = null;
    itemErr = null;
    render();
    archiveCard(id).then(undefined, (e: unknown) => {
      if (!alive()) return;
      card.gone = false;
      if (loc) cols[loc.col].cards.splice(Math.min(loc.index, cols[loc.col].cards.length), 0, card);
      archiveError = `archive error: ${msgOf(e)}`;
      render();
    });
  }

  function flipItem(cardId: number, item: UiItem): void {
    if (item.pending || item.id === null) return;
    const itemId = item.id;
    itemErr = null;
    const card = findCard(cardId);
    const next = !item.done;
    item.done = next;
    if (card) card.done += next ? 1 : -1;
    render();
    toggleItem(cardId, itemId, next).then(undefined, (e: unknown) => {
      if (!alive()) return;
      item.done = !next;
      if (card && !card.gone) card.done += next ? -1 : 1;
      if (selectedId === cardId) itemErr = { cardId, msg: `item error: ${msgOf(e)}` };
      render();
    });
  }

  function submitItem(): void {
    const card = selectedCard();
    const text = itemInput.value.trim();
    if (!card || card.pending || card.id === null || !text) return;
    const cardId = card.id;
    itemErr = null;
    itemInput.value = "";
    let cl = checklists.get(cardId);
    if (!cl) {
      cl = { status: "loading", error: null, items: [] };
      checklists.set(cardId, cl);
    }
    const item: UiItem = { id: null, text, done: false, pending: true };
    cl.items.push(item);
    card.total += 1;
    render();
    addItem(cardId, text).then(res => {
      if (!alive()) return;
      item.id = res.id;
      item.pending = false;
      render();
    }, (e: unknown) => {
      if (!alive()) return;
      const cur = checklists.get(cardId);
      if (cur) cur.items = cur.items.filter(i => i !== item);
      if (!card.gone) card.total -= 1;
      if (selectedId === cardId) itemErr = { cardId, msg: `item error: ${msgOf(e)}` };
      render();
    });
  }

  // ---- start
  render();
  for (const c of COLUMNS) loadColumn(c);
}

// ---------------------------------------------------------------- archive page

/**
 * The archive page. Leaving it discards it; opening it again loads it again.
 */
function mountArchive(root: HTMLElement, alive: () => boolean): void {
  let status: Status = "loading";
  let error: string | null = null;
  let items: { id: number; title: string }[] = [];
  let restoreErr: string | null = null;
  const list = el("div", { "data-testid": "archived", class: "archived" });

  function render(): void {
    const nodes: Child[] = [];
    if (status === "loading") nodes.push(el("p", {}, "loading archive"));
    else if (status === "error") nodes.push(el("p", { class: "err" }, `archive error: ${error ?? ""}`));
    else {
      for (const item of items) {
        nodes.push(el("div", { class: "row" },
          el("span", { "data-testid": "archived-card" }, `#${item.id} ${item.title}`),
          el("button", { "data-testid": "restore", type: "button", onclick: () => restore(item) }, "Restore")));
      }
    }
    if (restoreErr) nodes.push(el("p", { class: "err" }, restoreErr));
    list.replaceChildren(...nodes.filter((n): n is Node => n !== null && n !== undefined && n !== false));
  }

  function restore(item: { id: number; title: string }): void {
    restoreErr = null;
    const idx = items.indexOf(item);
    items = items.filter(i => i !== item);
    render();
    restoreCard(item.id).then(undefined, (e: unknown) => {
      if (!alive()) return;
      items.splice(Math.min(idx, items.length), 0, item);
      restoreErr = `restore error: ${msgOf(e)}`;
      render();
    });
  }

  root.append(list);
  render();
  fetchArchived().then((found: Archived[]) => {
    if (!alive()) return;
    items = found.map(x => ({ id: x.id, title: x.title }));
    status = "ok";
    render();
  }, (e: unknown) => {
    if (!alive()) return;
    status = "error";
    error = msgOf(e);
    render();
  });
}

