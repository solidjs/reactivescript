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
import type { Column } from "./api.js";

type CardView = { id: number | null; title: string; done: number; total: number };
type ColState = { status: "loading" | "ok" | "error"; cards: CardView[]; error: string };
type ItemView = { id: number | null; text: string; done: boolean };
type Check = { status: "idle" | "loading" | "ok" | "error"; items: ItemView[]; error: string };
type Dir = "left" | "right" | "up" | "down";
type Page = "board" | "archive";

const COLS: Column[] = ["todo", "doing", "done"];
const NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const LIMIT = 3;

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function mk<K extends keyof HTMLElementTagNameMap>(tag: K, testid?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (testid) node.dataset.testid = testid;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(testid: string, text: string, onClick: () => void): HTMLButtonElement {
  const b = mk("button", testid, text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

function textInput(testid: string, placeholder: string): HTMLInputElement {
  const i = mk("input", testid);
  i.type = "text";
  i.placeholder = placeholder;
  return i;
}

const freshCol = (): ColState => ({ status: "loading", cards: [], error: "" });

function boardPage(main: HTMLElement, alive: () => boolean): void {
  const cols: Record<Column, ColState> = { todo: freshCol(), doing: freshCol(), done: freshCol() };
  let moveError = "";
  let addError = "";
  let archiveError = "";
  let selected: number | null = null;
  let renameError = "";
  let itemError = "";
  let check: Check = { status: "idle", items: [], error: "" };
  let checkToken = 0;

  const findCard = (id: number): { col: Column; idx: number; card: CardView } | undefined => {
    for (const col of COLS) {
      const idx = cols[col].cards.findIndex(c => c.id === id);
      if (idx >= 0) return { col, idx, card: cols[col].cards[idx] };
    }
    return undefined;
  };
  const locate = (card: CardView): { col: Column; idx: number } | undefined => {
    for (const col of COLS) {
      const idx = cols[col].cards.indexOf(card);
      if (idx >= 0) return { col, idx };
    }
    return undefined;
  };
  // a column that is not loaded, or Doing when it is full, takes no cards
  const blocked = (target: Column): boolean =>
    cols[target].status !== "ok" || (target === "doing" && cols.doing.cards.length >= LIMIT);

  // ---- static skeleton: inputs and buttons persist across renders ----
  const moveErr = mk("p", "move-error");
  const archiveErr = mk("p", "archive-error");
  const board = mk("div", "board");
  const detail = mk("section", "detail");

  const newCard = textInput("new-card", "New card title");
  const addErr = mk("p", "add-error");
  const addBtn = button("add-card", "Add card", () => addFromInput());
  newCard.addEventListener("keydown", e => { if (e.key === "Enter") addFromInput(); });
  const newCardRow = mk("div", "new-card-row");
  newCardRow.append(newCard, addBtn, addErr);

  type ColEls = { section: HTMLElement; head: HTMLElement; status: HTMLElement; list: HTMLUListElement };
  const colEls = {} as Record<Column, ColEls>;
  for (const col of COLS) {
    const section = mk("section", `col-${col}`);
    const head = mk("h2", `head-${col}`);
    const status = mk("div");
    const list = mk("ul");
    section.append(head, status, list);
    if (col === "todo") section.append(newCardRow);
    colEls[col] = { section, head, status, list };
    board.append(section);
  }

  const emptyP = mk("p", undefined, "select a card");
  const selBox = mk("div");
  selBox.hidden = true;
  const titleP = mk("h2");
  const colP = mk("p");
  const titleInput = textInput("title-input", "Card title");
  titleInput.addEventListener("keydown", e => { if (e.key === "Enter") rename(); });
  const renameBtn = button("rename", "rename", () => rename());
  const renameP = mk("p", "rename-error");
  const archiveBtn = button("archive", "archive", () => archiveSelected());
  const checkBox = mk("div", "checklist");
  const itemInput = textInput("item-input", "New checklist item");
  itemInput.addEventListener("keydown", e => { if (e.key === "Enter") addItemFromInput(); });
  const addItemBtn = button("add-item", "Add item", () => addItemFromInput());
  const itemErrP = mk("p", "item-error");
  selBox.append(titleP, colP, titleInput, renameBtn, renameP, archiveBtn, checkBox, itemInput, addItemBtn, itemErrP);
  detail.append(emptyP, selBox);

  main.replaceChildren(moveErr, board, archiveErr, detail);

  // ---- rendering ----
  const cardRow = (col: Column, card: CardView): HTMLLIElement => {
    const li = mk("li");
    const el = mk(
      "div",
      "card",
      card.id === null ? `${card.title} (adding…)` : `#${card.id} ${card.title} · ${card.done}/${card.total}`,
    );
    li.append(el);
    if (card.id === null) return li;
    const id = card.id;
    el.tabIndex = 0;
    el.setAttribute("role", "button");
    el.classList.toggle("selected", selected === id);
    el.addEventListener("click", () => select(id));
    el.addEventListener("keydown", e => { if (e.key === "Enter") select(id); });

    const ci = COLS.indexOf(col);
    const idx = cols[col].cards.indexOf(card);
    const n = cols[col].cards.length;
    const moves = mk("span");
    moves.className = "moves";
    const options: { dir: Dir; shown: boolean; disabled: boolean }[] = [
      { dir: "left", shown: ci > 0, disabled: ci > 0 && blocked(COLS[ci - 1]) },
      { dir: "right", shown: ci < COLS.length - 1, disabled: ci < COLS.length - 1 && blocked(COLS[ci + 1]) },
      { dir: "up", shown: idx > 0, disabled: false },
      { dir: "down", shown: idx < n - 1, disabled: false },
    ];
    for (const o of options) {
      if (!o.shown) continue;
      const b = button(o.dir, o.dir, () => move(card, o.dir));
      b.disabled = o.disabled;
      moves.append(b);
    }
    li.append(moves);
    return li;
  };

  const renderCols = (): void => {
    for (const col of COLS) {
      const s = cols[col];
      const e = colEls[col];
      e.head.textContent = s.status === "ok" ? `${NAME[col]} (${s.cards.length})` : NAME[col];
      e.status.replaceChildren();
      if (s.status === "loading") e.status.append(mk("span", undefined, "loading"));
      else if (s.status === "error") {
        e.status.append(mk("span", undefined, `error: ${s.error}`), button(`retry-${col}`, "retry", () => load(col)));
      }
      e.list.replaceChildren(...(s.status === "ok" ? s.cards.map(c => cardRow(col, c)) : []));
    }
  };

  const renderDetail = (): void => {
    const found = selected === null ? undefined : findCard(selected);
    emptyP.hidden = found !== undefined;
    selBox.hidden = found === undefined;
    if (!found) return;
    titleP.textContent = `#${found.card.id} ${found.card.title}`;
    colP.textContent = `in ${NAME[found.col]}`;
    renameP.textContent = renameError;
    itemErrP.textContent = itemError;
    checkBox.replaceChildren();
    if (check.status === "loading") checkBox.append(mk("p", undefined, "loading checklist"));
    else if (check.status === "error") checkBox.append(mk("p", undefined, `checklist error: ${check.error}`));
    else if (check.status === "ok") {
      const ul = mk("ul");
      for (const item of check.items) {
        const li = mk("li");
        const label = `${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`;
        li.append(mk("span", "item", label));
        if (item.id !== null) li.append(button("toggle", "toggle", () => toggle(item)));
        ul.append(li);
      }
      const done = check.items.filter(i => i.done).length;
      checkBox.append(ul, mk("p", "progress", `${done}/${check.items.length} done`));
    }
  };

  const render = (): void => {
    renderCols();
    renderDetail();
    moveErr.textContent = moveError;
    addErr.textContent = addError;
    archiveErr.textContent = archiveError;
  };

  // ---- columns ----
  const load = (col: Column): void => {
    cols[col] = freshCol();
    render();
    fetchCards(col).then(
      cards => {
        if (!alive()) return;
        cols[col] = {
          status: "ok",
          cards: cards.map(c => ({ id: c.id, title: c.title, done: c.done, total: c.total })),
          error: "",
        };
        render();
      },
      e => {
        if (!alive()) return;
        cols[col] = { status: "error", cards: [], error: msg(e) };
        render();
      },
    );
  };

  const move = (card: CardView, dir: Dir): void => {
    const from = locate(card);
    if (!from || card.id === null) return;
    const ci = COLS.indexOf(from.col);
    let to: Column = from.col;
    let at: number;
    if (dir === "left" || dir === "right") {
      const target = COLS[ci + (dir === "left" ? -1 : 1)];
      if (!target || blocked(target)) return;
      to = target;
      at = cols[target].cards.length;
    } else {
      at = dir === "up" ? from.idx - 1 : from.idx + 1;
      if (at < 0 || at >= cols[from.col].cards.length) return;
    }
    const id = card.id;
    cols[from.col].cards.splice(from.idx, 1);
    cols[to].cards.splice(at, 0, card);
    moveError = "";
    render();
    moveCard(id, to, at).catch(e => {
      if (!alive()) return;
      const now = locate(card);
      if (now) cols[now.col].cards.splice(now.idx, 1);
      cols[from.col].cards.splice(Math.min(from.idx, cols[from.col].cards.length), 0, card);
      moveError = `move error: ${msg(e)}`;
      render();
    });
  };

  const addFromInput = (): void => {
    const title = newCard.value.trim();
    if (!title || cols.todo.status !== "ok") return;
    newCard.value = "";
    addError = "";
    const card: CardView = { id: null, title, done: 0, total: 0 };
    cols.todo.cards.push(card);
    render();
    addCard("todo", title).then(
      res => {
        if (!alive()) return;
        card.id = res.id;
        card.title = res.title;
        render();
      },
      e => {
        if (!alive()) return;
        const i = cols.todo.cards.indexOf(card);
        if (i >= 0) cols.todo.cards.splice(i, 1);
        addError = `add error: ${msg(e)}`;
        render();
      },
    );
  };

  // ---- detail ----
  const clearSelection = (): void => {
    selected = null;
    checkToken++;
    check = { status: "idle", items: [], error: "" };
    renameError = "";
    itemError = "";
    titleInput.value = "";
    itemInput.value = "";
  };

  const select = (id: number): void => {
    if (selected === id) return;
    selected = id;
    const token = ++checkToken;
    renameError = "";
    itemError = "";
    check = { status: "loading", items: [], error: "" };
    titleInput.value = "";
    itemInput.value = "";
    render();
    fetchChecklist(id).then(
      items => {
        if (!alive() || token !== checkToken) return;
        check = {
          status: "ok",
          items: items.map(i => ({ id: i.id, text: i.text, done: i.done })),
          error: "",
        };
        render();
      },
      e => {
        if (!alive() || token !== checkToken) return;
        check = { status: "error", items: [], error: msg(e) };
        render();
      },
    );
  };

  const rename = (): void => {
    const title = titleInput.value.trim();
    if (!title || selected === null) return;
    const id = selected;
    const found = findCard(id);
    if (!found) return;
    const card = found.card;
    const old = card.title;
    renameError = "";
    card.title = title;
    render();
    renameCard(id, title).catch(e => {
      if (!alive()) return;
      card.title = old;
      if (selected === id) renameError = `rename error: ${msg(e)}`;
      render();
    });
  };

  const archiveSelected = (): void => {
    if (selected === null) return;
    const id = selected;
    const from = findCard(id);
    if (!from) return;
    cols[from.col].cards.splice(from.idx, 1);
    clearSelection();
    archiveError = "";
    render();
    archiveCard(id).catch(e => {
      if (!alive()) return;
      cols[from.col].cards.splice(Math.min(from.idx, cols[from.col].cards.length), 0, from.card);
      archiveError = `archive error: ${msg(e)}`;
      render();
    });
  };

  const toggle = (item: ItemView): void => {
    if (selected === null || item.id === null) return;
    const cardId = selected;
    const itemId = item.id;
    const done = !item.done;
    const found = findCard(cardId);
    itemError = "";
    item.done = done;
    if (found) found.card.done += done ? 1 : -1;
    render();
    toggleItem(cardId, itemId, done).catch(e => {
      if (!alive()) return;
      item.done = !done;
      if (found) found.card.done += done ? -1 : 1;
      if (selected === cardId) itemError = `item error: ${msg(e)}`;
      render();
    });
  };

  const addItemFromInput = (): void => {
    const text = itemInput.value.trim();
    if (!text || selected === null || check.status !== "ok") return;
    const cardId = selected;
    const list = check.items;
    itemInput.value = "";
    itemError = "";
    const item: ItemView = { id: null, text, done: false };
    list.push(item);
    const found = findCard(cardId);
    if (found) found.card.total += 1;
    render();
    addItem(cardId, text).then(
      res => {
        if (!alive()) return;
        item.id = res.id;
        item.text = res.text;
        item.done = res.done;
        render();
      },
      e => {
        if (!alive()) return;
        const i = list.indexOf(item);
        if (i >= 0) list.splice(i, 1);
        if (found) found.card.total -= 1;
        if (selected === cardId) itemError = `item error: ${msg(e)}`;
        render();
      },
    );
  };

  for (const col of COLS) load(col);
}

function archivePage(main: HTMLElement, alive: () => boolean): void {
  type Row = { id: number; title: string };
  let status: "loading" | "ok" | "error" = "loading";
  let error = "";
  let rows: Row[] = [];
  let restoreError = "";

  const statusP = mk("p");
  const list = mk("ul");
  const box = mk("section", "archived");
  box.append(statusP, list);
  const restoreP = mk("p", "restore-error");
  main.replaceChildren(box, restoreP);

  const restore = (row: Row): void => {
    const idx = rows.indexOf(row);
    if (idx < 0) return;
    rows.splice(idx, 1);
    restoreError = "";
    render();
    restoreCard(row.id).catch(e => {
      if (!alive()) return;
      rows.splice(Math.min(idx, rows.length), 0, row);
      restoreError = `restore error: ${msg(e)}`;
      render();
    });
  };

  const rowEl = (row: Row): HTMLLIElement => {
    const li = mk("li");
    li.append(mk("span", "archived-card", `#${row.id} ${row.title}`), button("restore", "restore", () => restore(row)));
    return li;
  };

  const render = (): void => {
    statusP.textContent = status === "loading" ? "loading archive" : status === "error" ? `archive error: ${error}` : "";
    list.replaceChildren(...(status === "ok" ? rows.map(rowEl) : []));
    restoreP.textContent = restoreError;
  };

  render();
  fetchArchived().then(
    got => {
      if (!alive()) return;
      rows = got.map(c => ({ id: c.id, title: c.title }));
      status = "ok";
      render();
    },
    e => {
      if (!alive()) return;
      status = "error";
      error = msg(e);
      render();
    },
  );
}

// ---- app shell: tabs and the open page ----
const style = mk(
  "style",
  undefined,
  `
  body { font-family: system-ui, sans-serif; margin: 0; padding: 16px; color: #1d1d1f; background: #fff; }
  nav { display: flex; gap: 8px; margin-bottom: 16px; }
  nav button[aria-current="page"] { font-weight: 700; text-decoration: underline; }
  main { max-width: 960px; }
  .board { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
  section[data-testid^="col-"] { background: #f5f5f7; border-radius: 8px; padding: 8px; min-width: 0; }
  h2 { font-size: 1rem; margin: 4px 0 8px; }
  ul { list-style: none; padding: 0; margin: 0; }
  li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-bottom: 6px; }
  .card { flex: 1 1 140px; background: #fff; border: 1px solid #d2d2d7; border-radius: 6px; padding: 6px 8px; cursor: pointer; word-break: break-word; }
  .card.selected { border-color: #0071e3; box-shadow: 0 0 0 2px #0071e333; }
  .moves { display: flex; gap: 2px; }
  .new-card-row { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }
  .new-card-row input { flex: 1 1 120px; min-width: 0; }
  section[data-testid="detail"] { margin-top: 16px; border-top: 1px solid #d2d2d7; padding-top: 12px; }
  input { padding: 6px; font: inherit; max-width: 100%; }
  button { font: inherit; padding: 4px 8px; }
  p[data-testid$="-error"], p[data-testid="move-error"] { color: #b00020; margin: 6px 0; }
  @media (prefers-color-scheme: dark) {
    body { color: #f5f5f7; background: #1c1c1e; }
    section[data-testid^="col-"] { background: #2c2c2e; }
    .card { background: #1c1c1e; border-color: #48484a; }
  }
  `,
);
export default function mount(root: HTMLElement): void {
  document.head.append(style);

  const nav = mk("nav");
  const main = mk("main");
  let session = 0;
  let current: Page | null = null;

  const tabBoard = button("tab-board", "Board", () => show("board"));
  const tabArchive = button("tab-archive", "Archive", () => show("archive"));
  nav.append(tabBoard, tabArchive);
  root.append(nav, main);

  function show(page: Page): void {
    if (page === current) return;
    current = page;
    session++;
    const mine = session;
    const alive = (): boolean => mine === session;
    tabBoard.setAttribute("aria-current", page === "board" ? "page" : "false");
    tabArchive.setAttribute("aria-current", page === "archive" ? "page" : "false");
    main.replaceChildren();
    if (page === "board") boardPage(main, alive);
    else archivePage(main, alive);
  }

  show("board");
}
