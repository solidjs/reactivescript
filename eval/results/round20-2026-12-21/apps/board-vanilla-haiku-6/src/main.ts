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

type Column = "todo" | "doing" | "done";
type Dir = "left" | "right" | "up" | "down";
type Status = "loading" | "ok" | "error";
// id is null while the server has not yet answered an add
type Card = { id: number | null; title: string; done: number; total: number; removed: boolean };
type ColState = { status: Status; error: string; cards: Card[] };
type CItem = { id: number | null; text: string; done: boolean };
type Checklist = { status: Status; error: string; items: CItem[] };
type ArchivedRow = { id: number; title: string };
type Page = { el: HTMLElement; dispose: () => void };
type Detail = {
  title: HTMLElement;
  col: HTMLElement;
  titleInput: HTMLInputElement;
  renameErr: HTMLElement;
  checklist: HTMLElement;
  progress: HTMLElement;
  itemInput: HTMLInputElement;
  addItem: HTMLButtonElement;
  itemErr: HTMLElement;
};

const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

const CSS = `
.tabs { display: flex; gap: 8px; margin-bottom: 12px; }
.tabs button[aria-pressed="true"] { font-weight: 700; text-decoration: underline; }
button { font: inherit; padding: 4px 8px; cursor: pointer; }
button:disabled { opacity: 0.45; cursor: not-allowed; }
input { font: inherit; padding: 4px; max-width: 100%; box-sizing: border-box; }
.errors:empty, .error:empty { display: none; }
.error { color: #c62828; margin: 4px 0; overflow-wrap: anywhere; }
.board { display: grid; grid-template-columns: minmax(0, 1fr) minmax(220px, 300px); gap: 16px; align-items: start; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.col { background: rgba(127, 127, 127, 0.08); border-radius: 8px; padding: 8px; min-width: 0; }
.col h2 { font-size: 1rem; margin: 4px 0 8px; }
.status { color: #666; }
.add { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.add input { flex: 1; min-width: 0; }
.card-row { display: flex; align-items: center; gap: 4px; margin-bottom: 6px; }
.card { flex: 1; min-width: 0; text-align: left; padding: 6px 8px; border: 1px solid rgba(127, 127, 127, 0.4); border-radius: 6px; background: Canvas; color: CanvasText; overflow-wrap: anywhere; }
.card.selected { outline: 2px solid currentColor; }
.card.pending { opacity: 0.6; }
.detail { border: 1px solid rgba(127, 127, 127, 0.4); border-radius: 8px; padding: 12px; min-width: 0; }
.detail > * { margin: 6px 0; }
.item-row { display: flex; gap: 6px; align-items: center; }
.row { display: flex; justify-content: space-between; gap: 8px; align-items: center; margin-bottom: 6px; }
@media (max-width: 760px) {
  .board { grid-template-columns: 1fr; }
  .columns { grid-template-columns: 1fr; }
}
`;

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const loadingCol = (): ColState => ({ status: "loading", error: "", cards: [] });

type Attrs = { t?: string; c?: string; text?: string; ph?: string };
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  a: Attrs = {},
  kids: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (a.t) node.dataset.testid = a.t;
  if (a.c) node.className = a.c;
  if (a.text !== undefined) node.textContent = a.text;
  if (a.ph !== undefined && "placeholder" in node) (node as HTMLInputElement).placeholder = a.ph;
  node.append(...kids);
  return node;
}

function btn(t: string, label: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const b = h("button", { t, text: label });
  b.type = "button";
  b.disabled = disabled;
  b.addEventListener("click", () => onClick());
  return b;
}

function toCard(c: { id: number; title: string; done: number; total: number }): Card {
  return { id: c.id, title: c.title, done: c.done, total: c.total, removed: false };
}

function toItem(i: { id: number; text: string; done: boolean }): CItem {
  return { id: i.id, text: i.text, done: i.done };
}

function boardPage(): Page {
  let live = true;
  const cols: Record<Column, ColState> = { todo: loadingCol(), doing: loadingCol(), done: loadingCol() };
  const loadSeq: Record<Column, number> = { todo: 0, doing: 0, done: 0 };
  let selected: number | null = null;
  let checklist: Checklist = { status: "loading", error: "", items: [] };
  let checklistSeq = 0;
  let moveError = "";
  let addError = "";
  let archiveError = "";
  let renameError = "";
  let itemError = "";
  let d: Detail | null = null;

  const heads = {} as Record<Column, HTMLElement>;
  const statuses = {} as Record<Column, HTMLElement>;
  const lists = {} as Record<Column, HTMLElement>;

  const el = h("section", { t: "page-board", c: "page" });
  const errorsEl = h("div", { c: "errors" });
  const moveErrEl = h("div", { t: "move-error", c: "error" });
  const archiveErrEl = h("div", { t: "archive-error", c: "error" });
  const columnsEl = h("div", { c: "columns" });
  const newCard = h("input", { t: "new-card", ph: "New card title" });
  const addErrEl = h("div", { t: "add-error", c: "error" });
  const addBtn = btn("add-card", "add", doAddNew);
  const detailEl = h("div", { t: "detail", c: "detail" });
  newCard.addEventListener("keydown", (e) => { if (e.key === "Enter") doAddNew(); });
  errorsEl.append(moveErrEl, archiveErrEl);

  for (const c of COLUMNS) {
    heads[c] = h("h2", { t: `head-${c}`, text: NAMES[c] });
    statuses[c] = h("div", { c: "status" });
    lists[c] = h("div", { c: "cards" });
    const kids: (Node | string)[] = [heads[c], statuses[c], lists[c]];
    if (c === "todo") kids.push(h("div", { c: "add" }, [newCard, addBtn, addErrEl]));
    columnsEl.append(h("section", { t: `col-${c}`, c: "col" }, kids));
  }
  el.append(errorsEl, h("div", { c: "board" }, [columnsEl, detailEl]));

  // ---- local model helpers ----

  function columnOf(card: Card): Column | null {
    for (const c of COLUMNS) if (cols[c].cards.includes(card)) return c;
    return null;
  }

  function detach(card: Card): { col: Column; idx: number } | null {
    for (const c of COLUMNS) {
      const i = cols[c].cards.indexOf(card);
      if (i >= 0) {
        cols[c].cards.splice(i, 1);
        return { col: c, idx: i };
      }
    }
    return null;
  }

  function place(card: Card, col: Column, idx: number): void {
    detach(card);
    cols[col].cards.splice(Math.min(idx, cols[col].cards.length), 0, card);
  }

  function selectedCard(): { card: Card; col: Column } | null {
    if (selected === null) return null;
    for (const c of COLUMNS) {
      const card = cols[c].cards.find((x) => x.id === selected);
      if (card) return { card, col: c };
    }
    return null;
  }

  // a column can take a card only once it has loaded, and Doing is capped
  function canEnter(c: Column): boolean {
    return cols[c].status === "ok" && !(c === "doing" && cols.doing.cards.length >= WIP_LIMIT);
  }

  // ---- loading ----

  function load(c: Column): void {
    const seq = ++loadSeq[c];
    cols[c] = loadingCol();
    render();
    fetchCards(c).then(
      (list) => {
        if (!live || seq !== loadSeq[c]) return;
        cols[c] = { status: "ok", error: "", cards: list.map(toCard) };
        render();
      },
      (e: unknown) => {
        if (!live || seq !== loadSeq[c]) return;
        cols[c] = { status: "error", error: errText(e), cards: [] };
        render();
      },
    );
  }

  // ---- board moves ----

  function move(card: Card, dir: Dir): void {
    const from = columnOf(card);
    const id = card.id;
    if (!from || id === null) return;
    const fromIdx = cols[from].cards.indexOf(card);
    moveError = "";
    let to: Column = from;
    let toIdx: number;
    if (dir === "left" || dir === "right") {
      to = COLUMNS[COLUMNS.indexOf(from) + (dir === "left" ? -1 : 1)];
      toIdx = cols[to].cards.length;
    } else {
      toIdx = dir === "up" ? fromIdx - 1 : fromIdx + 1;
    }
    place(card, to, toIdx);
    render();
    moveCard(id, to, toIdx).catch((e: unknown) => {
      if (!live) return;
      if (!card.removed) place(card, from, fromIdx);
      moveError = `move error: ${errText(e)}`;
      render();
    });
  }

  function cardRow(c: Column, card: Card, i: number): HTMLElement {
    const cards = cols[c].cards;
    if (card.id === null) {
      return h("div", { c: "card-row" }, [h("div", { t: "card", c: "card pending", text: `${card.title} (adding…)` })]);
    }
    const id = card.id;
    const body = h("button", {
      t: "card",
      c: selected === id ? "card selected" : "card",
      text: `#${id} ${card.title} · ${card.done}/${card.total}`,
    });
    body.type = "button";
    body.addEventListener("click", () => doSelect(id));
    const row = h("div", { c: "card-row" }, [body]);
    const idx = COLUMNS.indexOf(c);
    if (idx > 0) {
      const target = COLUMNS[idx - 1];
      row.append(btn("left", "left", () => move(card, "left"), !canEnter(target)));
    }
    if (idx < COLUMNS.length - 1) {
      const target = COLUMNS[idx + 1];
      row.append(btn("right", "right", () => move(card, "right"), !canEnter(target)));
    }
    if (i > 0 && cards[i - 1].id !== null) row.append(btn("up", "up", () => move(card, "up")));
    if (i < cards.length - 1 && cards[i + 1].id !== null) row.append(btn("down", "down", () => move(card, "down")));
    return row;
  }

  // ---- adding to To do ----

  function doAddNew(): void {
    const title = newCard.value.trim();
    if (!title || cols.todo.status !== "ok") return;
    addError = "";
    const card: Card = { id: null, title, done: 0, total: 0, removed: false };
    cols.todo.cards.push(card);
    newCard.value = "";
    render();
    addCard("todo", title).then(
      (res) => {
        if (!live) return;
        card.id = res.id;
        render();
      },
      (e: unknown) => {
        if (!live) return;
        detach(card);
        card.removed = true;
        addError = `add error: ${errText(e)}`;
        render();
      },
    );
  }

  // ---- selection and detail ----

  function doSelect(id: number): void {
    selected = id;
    renameError = "";
    itemError = "";
    checklist = { status: "loading", error: "", items: [] };
    const seq = ++checklistSeq;
    showDetail();
    render();
    fetchChecklist(id).then(
      (items) => {
        if (!live || seq !== checklistSeq) return;
        checklist = { status: "ok", error: "", items: items.map(toItem) };
        render();
      },
      (e: unknown) => {
        if (!live || seq !== checklistSeq) return;
        checklist = { status: "error", error: errText(e), items: [] };
        render();
      },
    );
  }

  function showDetail(): void {
    if (selected === null) {
      d = null;
      detailEl.textContent = "select a card";
      return;
    }
    const title = h("div", { t: "detail-title" });
    const col = h("div", { t: "detail-col" });
    const titleInput = h("input", { t: "title-input", ph: "New title" });
    titleInput.addEventListener("keydown", (e) => { if (e.key === "Enter") doRename(); });
    const renameErr = h("div", { t: "rename-error", c: "error" });
    const checklistEl = h("div", { t: "checklist" });
    const progressEl = h("div", { t: "progress" });
    const itemInput = h("input", { t: "item-input", ph: "New item" });
    itemInput.addEventListener("keydown", (e) => { if (e.key === "Enter") doAddItem(); });
    const addItemBtn = btn("add-item", "add item", doAddItem);
    const itemErr = h("div", { t: "item-error", c: "error" });
    d = {
      title,
      col,
      titleInput,
      renameErr,
      checklist: checklistEl,
      progress: progressEl,
      itemInput,
      addItem: addItemBtn,
      itemErr,
    };
    detailEl.replaceChildren(
      title,
      col,
      titleInput,
      btn("rename", "rename", doRename),
      renameErr,
      btn("archive", "archive", doArchive),
      checklistEl,
      progressEl,
      itemInput,
      addItemBtn,
      itemErr,
    );
  }

  function renderDetail(): void {
    const dd = d;
    const s = selectedCard();
    if (!dd || !s) return;
    dd.title.textContent = `#${s.card.id} ${s.card.title}`;
    dd.col.textContent = `in ${NAMES[s.col]}`;
    dd.renameErr.textContent = renameError;
    dd.itemErr.textContent = itemError;
    const list = checklist;
    dd.addItem.disabled = list.status !== "ok";
    if (list.status === "loading") {
      dd.checklist.replaceChildren("loading checklist");
      dd.progress.textContent = "";
    } else if (list.status === "error") {
      dd.checklist.replaceChildren(`checklist error: ${list.error}`);
      dd.progress.textContent = "";
    } else {
      dd.checklist.replaceChildren(...list.items.map(itemRow));
      const done = list.items.filter((i) => i.done).length;
      dd.progress.textContent = `${done}/${list.items.length} done`;
    }
  }

  function itemRow(item: CItem): HTMLElement {
    const label = `${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`;
    const kids: Node[] = [h("span", { t: "item", text: label })];
    if (item.id !== null) kids.push(btn("toggle", "toggle", () => doToggle(item)));
    return h("div", { c: "item-row" }, kids);
  }

  // ---- rename, archive ----

  function doRename(): void {
    const s = selectedCard();
    const input = d?.titleInput;
    if (!s || !input) return;
    const title = input.value.trim();
    const card = s.card;
    const id = card.id;
    if (!title || id === null) return;
    renameError = "";
    const old = card.title;
    card.title = title;
    render();
    renameCard(id, title).catch((e: unknown) => {
      if (!live) return;
      card.title = old;
      if (selected === id) renameError = `rename error: ${errText(e)}`;
      render();
    });
  }

  function doArchive(): void {
    const s = selectedCard();
    if (!s) return;
    const card = s.card;
    const id = card.id;
    if (id === null) return;
    const at = detach(card);
    if (!at) return;
    selected = null;
    checklistSeq++;
    checklist = { status: "loading", error: "", items: [] };
    renameError = "";
    itemError = "";
    archiveError = "";
    card.removed = true;
    showDetail();
    render();
    archiveCard(id).catch((e: unknown) => {
      if (!live) return;
      card.removed = false;
      place(card, at.col, at.idx);
      archiveError = `archive error: ${errText(e)}`;
      render();
    });
  }

  // ---- checklist ----

  function doToggle(item: CItem): void {
    const s = selectedCard();
    const cardId = selected;
    const itemId = item.id;
    if (!s || cardId === null || itemId === null) return;
    const card = s.card;
    itemError = "";
    const now = !item.done;
    item.done = now;
    card.done += now ? 1 : -1;
    render();
    toggleItem(cardId, itemId, now).catch((e: unknown) => {
      if (!live) return;
      item.done = !now;
      card.done += now ? -1 : 1;
      if (selected === cardId) itemError = `item error: ${errText(e)}`;
      render();
    });
  }

  function doAddItem(): void {
    const s = selectedCard();
    const list = checklist;
    const cardId = selected;
    if (!s || !d || cardId === null || list.status !== "ok") return;
    const input = d.itemInput;
    const text = input.value.trim();
    if (!text) return;
    const card = s.card;
    itemError = "";
    const item: CItem = { id: null, text, done: false };
    list.items.push(item);
    card.total += 1;
    input.value = "";
    render();
    addItem(cardId, text).then(
      (res) => {
        if (!live) return;
        item.id = res.id;
        item.done = res.done;
        render();
      },
      (e: unknown) => {
        if (!live) return;
        const at = list.items.indexOf(item);
        if (at >= 0) list.items.splice(at, 1);
        card.total -= 1;
        if (selected === cardId) itemError = `item error: ${errText(e)}`;
        render();
      },
    );
  }

  // ---- rendering ----

  function renderColumn(c: Column): void {
    const st = cols[c];
    heads[c].textContent = st.status === "ok" ? `${NAMES[c]} (${st.cards.length})` : NAMES[c];
    const status = statuses[c];
    status.replaceChildren();
    if (st.status === "loading") status.textContent = "loading";
    else if (st.status === "error") status.append(`error: ${st.error}`, btn(`retry-${c}`, "retry", () => load(c)));
    lists[c].replaceChildren(...st.cards.map((card, i) => cardRow(c, card, i)));
  }

  function render(): void {
    for (const c of COLUMNS) renderColumn(c);
    addBtn.disabled = cols.todo.status !== "ok";
    moveErrEl.textContent = moveError;
    addErrEl.textContent = addError;
    archiveErrEl.textContent = archiveError;
    renderDetail();
  }

  showDetail();
  for (const c of COLUMNS) load(c);

  return {
    el,
    dispose: () => {
      live = false;
    },
  };
}

function archivePage(): Page {
  let live = true;
  let list: { status: Status; error: string; items: ArchivedRow[] } = { status: "loading", error: "", items: [] };
  let restoreError = "";
  const el = h("section", { t: "page-archive", c: "page" });
  const listEl = h("div", { t: "archived", c: "archived" });
  const restoreErrEl = h("div", { t: "restore-error", c: "error" });
  el.append(h("h2", { text: "Archive" }), listEl, restoreErrEl);

  function restore(a: ArchivedRow): void {
    const at = list.items.indexOf(a);
    if (at < 0) return;
    restoreError = "";
    list.items.splice(at, 1);
    render();
    restoreCard(a.id).catch((e: unknown) => {
      if (!live) return;
      list.items.splice(Math.min(at, list.items.length), 0, a);
      restoreError = `restore error: ${errText(e)}`;
      render();
    });
  }

  function render(): void {
    restoreErrEl.textContent = restoreError;
    if (list.status === "loading") {
      listEl.textContent = "loading archive";
    } else if (list.status === "error") {
      listEl.textContent = `archive error: ${list.error}`;
    } else {
      listEl.replaceChildren(
        ...list.items.map((a) =>
          h("div", { c: "row" }, [
            h("div", { t: "archived-card", c: "card", text: `#${a.id} ${a.title}` }),
            btn("restore", "restore", () => restore(a)),
          ]),
        ),
      );
    }
  }

  fetchArchived().then(
    (items) => {
      if (!live) return;
      list = { status: "ok", error: "", items: items.map((x) => ({ id: x.id, title: x.title })) };
      render();
    },
    (e: unknown) => {
      if (!live) return;
      list = { status: "error", error: errText(e), items: [] };
      render();
    },
  );
  render();

  return {
    el,
    dispose: () => {
      live = false;
    },
  };
}

export default function mount(root: HTMLElement): void {
  root.replaceChildren();
  const tabBoard = btn("tab-board", "Board", () => show("board"));
  const tabArchive = btn("tab-archive", "Archive", () => show("archive"));
  const body = h("main", { c: "body" });
  let current: Page | null = null;
  let shown: "board" | "archive" | null = null;

  // leaving a page discards it; opening it again starts it afresh
  const show = (name: "board" | "archive"): void => {
    if (name === shown) return;
    current?.dispose();
    const page = name === "board" ? boardPage() : archivePage();
    current = page;
    shown = name;
    body.replaceChildren(page.el);
    tabBoard.setAttribute("aria-pressed", String(name === "board"));
    tabArchive.setAttribute("aria-pressed", String(name === "archive"));
  };

  root.append(h("style", {}, [CSS]), h("nav", { c: "tabs" }, [tabBoard, tabArchive]), body);
  show("board");
}
