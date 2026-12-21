import * as api from "./api.js";
import type { Card, Column, Item, Archived } from "./api.js";

const COLUMNS: Column[] = ["todo", "doing", "done"];
const COLUMN_NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

function errMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: { testid?: string; text?: string; cls?: string } = {},
  children: (Node | null | undefined | false)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs.testid) node.setAttribute("data-testid", attrs.testid);
  if (attrs.cls) node.className = attrs.cls;
  if (attrs.text !== undefined) node.textContent = attrs.text;
  for (const c of children) if (c) node.appendChild(c);
  return node;
}

function button(testid: string, label: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const b = el("button", { testid, text: label });
  b.type = "button";
  b.disabled = disabled;
  b.addEventListener("click", onClick);
  return b;
}

function onEnter(input: HTMLInputElement, fn: () => void): void {
  input.addEventListener("keydown", ev => {
    if (ev.key === "Enter") { ev.preventDefault(); fn(); }
  });
}

/** Something on screen that can be torn down when its page is left. */
interface Page { root: HTMLElement; dispose(): void }

// ---------------------------------------------------------------------------------------------------------------------
// Board page

type ColState = { status: "loading" | "error" | "ready"; error: string; cards: Card[]; token: number };

type BoardOp =
  | { kind: "move"; seq: number; id: number; col: Column; index: number }
  | { kind: "rename"; seq: number; id: number; title: string }
  | { kind: "archive"; seq: number; id: number }
  | { kind: "add"; seq: number; title: string };

type ItemOp =
  | { kind: "toggle"; seq: number; cardId: number; itemId: number; done: boolean }
  | { kind: "additem"; seq: number; cardId: number; text: string };

type ShownCard = { id: number | null; key: number; title: string; done: number; total: number; adding: boolean };
type ShownItem = { id: number | null; key: number; text: string; done: boolean; adding: boolean };

function createBoard(): Page {
  let alive = true;
  let seq = 0;

  const cols: Record<Column, ColState> = {
    todo: { status: "loading", error: "", cards: [], token: 0 },
    doing: { status: "loading", error: "", cards: [], token: 0 },
    done: { status: "loading", error: "", cards: [], token: 0 },
  };
  let boardOps: BoardOp[] = [];
  let itemOps: ItemOp[] = [];
  /** last known server checklist per card */
  const itemStore = new Map<number, Item[]>();

  let selectedId: number | null = null;
  let checklist: { cardId: number; status: "loading" | "error" | "ready"; error: string; token: number } | null = null;
  let checklistToken = 0;

  let moveError = "";
  let addError = "";
  let archiveError = "";
  let renameError = "";
  let itemError = "";

  // ---- persistent elements ----
  const root = el("div", { cls: "board-page" });
  const columnsEl = el("div", { cls: "columns" });
  const colEls = {} as Record<Column, { section: HTMLElement; head: HTMLElement; body: HTMLElement }>;
  const newCardInput = el("input", { testid: "new-card" });
  newCardInput.type = "text";
  newCardInput.placeholder = "New card title";
  const addCardBtn = button("add-card", "Add card", () => addCardAction());
  onEnter(newCardInput, () => addCardAction());
  const addErrorSlot = el("div", { cls: "slot" });

  for (const c of COLUMNS) {
    const head = el("h2", { testid: `head-${c}` });
    const body = el("div", { cls: "col-body" });
    const section = el("section", { testid: `col-${c}`, cls: "column" }, [head, body]);
    colEls[c] = { section, head, body };
    const wrap = el("div", { cls: "column-wrap" }, [section]);
    if (c === "todo") wrap.appendChild(el("div", { cls: "add-card" }, [newCardInput, addCardBtn, addErrorSlot]));
    columnsEl.appendChild(wrap);
  }
  const moveErrorSlot = el("div", { cls: "slot" });
  const archiveErrorSlot = el("div", { cls: "slot" });

  const detail = el("aside", { testid: "detail", cls: "detail" });
  const emptyDetail = el("p", { text: "select a card" });
  const detailTitle = el("h3");
  const detailColumn = el("p");
  const titleInput = el("input", { testid: "title-input" });
  titleInput.type = "text";
  titleInput.placeholder = "New title";
  const renameBtn = button("rename", "Rename", () => renameAction());
  onEnter(titleInput, () => renameAction());
  const renameErrorSlot = el("div", { cls: "slot" });
  const archiveBtn = button("archive", "Archive", () => archiveAction());
  const checklistEl = el("div", { testid: "checklist", cls: "checklist" });
  const progressSlot = el("div", { cls: "slot" });
  const itemInput = el("input", { testid: "item-input" });
  itemInput.type = "text";
  itemInput.placeholder = "New item";
  const addItemBtn = button("add-item", "Add item", () => addItemAction());
  onEnter(itemInput, () => addItemAction());
  const itemErrorSlot = el("div", { cls: "slot" });
  const selectedDetail = el("div", {}, [
    detailTitle,
    detailColumn,
    el("div", { cls: "row" }, [titleInput, renameBtn]),
    renameErrorSlot,
    el("div", { cls: "row" }, [archiveBtn]),
    checklistEl,
    progressSlot,
    el("div", { cls: "row" }, [itemInput, addItemBtn]),
    itemErrorSlot,
  ]);
  detail.appendChild(emptyDetail);
  let detailShowsSelected = false;

  root.append(columnsEl, moveErrorSlot, archiveErrorSlot, detail);

  // ---- loading ----
  function loadColumn(c: Column): void {
    const token = ++cols[c].token;
    cols[c].status = "loading";
    cols[c].error = "";
    render();
    api.fetchCards(c).then(
      cards => {
        if (!alive || cols[c].token !== token) return;
        cols[c].status = "ready";
        cols[c].cards = Array.isArray(cards) ? cards.map(x => ({ ...x })) : [];
        // a card can only be in one column: drop it from the others
        const ids = new Set(cols[c].cards.map(x => x.id));
        for (const o of COLUMNS) if (o !== c) cols[o].cards = cols[o].cards.filter(x => !ids.has(x.id));
        render();
      },
      e => {
        if (!alive || cols[c].token !== token) return;
        cols[c].status = "error";
        cols[c].error = errMessage(e);
        render();
      },
    );
  }

  // ---- derived view ----
  function shownItemsFor(cardId: number): ShownItem[] | null {
    const base = itemStore.get(cardId);
    if (!base) return null;
    const items: ShownItem[] = base.map(i => ({ id: i.id, key: -i.id - 1, text: i.text, done: i.done, adding: false }));
    for (const op of itemOps) {
      if (op.cardId !== cardId) continue;
      if (op.kind === "toggle") {
        const it = items.find(i => i.id === op.itemId);
        if (it) it.done = op.done;
      } else {
        items.push({ id: null, key: op.seq, text: op.text, done: false, adding: true });
      }
    }
    return items;
  }

  function shownColumns(): Record<Column, ShownCard[]> {
    const out = {} as Record<Column, ShownCard[]>;
    for (const c of COLUMNS) {
      out[c] = cols[c].cards.map(x => ({ id: x.id, key: -x.id - 1, title: x.title, done: x.done, total: x.total, adding: false }));
    }
    const findAndRemove = (id: number): ShownCard | null => {
      let found: ShownCard | null = null;
      for (const c of COLUMNS) {
        const i = out[c].findIndex(x => x.id === id);
        if (i >= 0) { const [x] = out[c].splice(i, 1); found = found ?? x; }
      }
      return found;
    };
    for (const op of boardOps) {
      if (op.kind === "move") {
        const card = findAndRemove(op.id);
        if (card) out[op.col].splice(Math.min(op.index, out[op.col].length), 0, card);
      } else if (op.kind === "rename") {
        for (const c of COLUMNS) for (const x of out[c]) if (x.id === op.id) x.title = op.title;
      } else if (op.kind === "archive") {
        findAndRemove(op.id);
      } else {
        out.todo.push({ id: null, key: op.seq, title: op.title, done: 0, total: 0, adding: true });
      }
    }
    // checklist changes still in flight show in the card's count
    for (const c of COLUMNS) for (const x of out[c]) {
      if (x.id === null || !itemOps.some(o => o.cardId === x.id)) continue;
      const base = itemStore.get(x.id);
      const shown = shownItemsFor(x.id);
      if (!base || !shown) continue;
      x.done += shown.filter(i => i.done).length - base.filter(i => i.done).length;
      x.total += shown.length - base.length;
    }
    return out;
  }

  function locate(shown: Record<Column, ShownCard[]>, id: number): { col: Column; index: number; card: ShownCard } | null {
    for (const c of COLUMNS) {
      const index = shown[c].findIndex(x => x.id === id);
      if (index >= 0) return { col: c, index, card: shown[c][index] };
    }
    return null;
  }

  // ---- base updates when the server accepts ----
  function baseCard(id: number): Card | null {
    for (const c of COLUMNS) { const x = cols[c].cards.find(y => y.id === id); if (x) return x; }
    return null;
  }

  function removeOp<T>(list: T[], op: T): T[] { return list.filter(o => o !== op); }

  // ---- actions ----
  function move(id: number, dir: "left" | "right" | "up" | "down"): void {
    const shown = shownColumns();
    const at = locate(shown, id);
    if (!at) return;
    const ci = COLUMNS.indexOf(at.col);
    let col: Column = at.col;
    let index: number;
    if (dir === "left" || dir === "right") {
      const ni = ci + (dir === "left" ? -1 : 1);
      if (ni < 0 || ni >= COLUMNS.length) return;
      col = COLUMNS[ni];
      if (cols[col].status !== "ready") return;
      if (col === "doing" && shown.doing.length >= WIP_LIMIT) return;
      index = shown[col].length;
    } else {
      index = at.index + (dir === "up" ? -1 : 1);
      if (index < 0 || index >= shown[col].length) return;
    }
    moveError = "";
    const op: BoardOp = { kind: "move", seq: ++seq, id, col, index };
    boardOps.push(op);
    render();
    api.moveCard(id, col, index).then(
      res => {
        if (!alive) return;
        boardOps = removeOp(boardOps, op);
        const toCol = res && COLUMNS.includes(res.column as Column) ? (res.column as Column) : col;
        const toIndex = res && typeof res.index === "number" ? res.index : index;
        let card: Card | null = null;
        for (const c of COLUMNS) {
          const i = cols[c].cards.findIndex(x => x.id === id);
          if (i >= 0) { const [x] = cols[c].cards.splice(i, 1); card = card ?? x; }
        }
        if (card) cols[toCol].cards.splice(Math.min(Math.max(0, toIndex), cols[toCol].cards.length), 0, card);
        render();
      },
      e => {
        if (!alive) return;
        boardOps = removeOp(boardOps, op);
        moveError = `move error: ${errMessage(e)}`;
        render();
      },
    );
  }

  function addCardAction(): void {
    const title = newCardInput.value.trim();
    if (!title || cols.todo.status !== "ready") return;
    addError = "";
    newCardInput.value = "";
    const op: BoardOp = { kind: "add", seq: ++seq, title };
    boardOps.push(op);
    render();
    api.addCard("todo", title).then(
      res => {
        if (!alive) return;
        boardOps = removeOp(boardOps, op);
        if (!baseCard(res.id)) cols.todo.cards.push({ id: res.id, title: res.title ?? title, done: 0, total: 0 });
        render();
      },
      e => {
        if (!alive) return;
        boardOps = removeOp(boardOps, op);
        addError = `add error: ${errMessage(e)}`;
        render();
      },
    );
  }

  function select(id: number): void {
    if (selectedId === id) return;
    selectedId = id;
    renameError = "";
    itemError = "";
    titleInput.value = "";
    itemInput.value = "";
    const token = ++checklistToken;
    checklist = { cardId: id, status: "loading", error: "", token };
    render();
    api.fetchChecklist(id).then(
      items => {
        if (!alive || !checklist || checklist.token !== token) return;
        const list = Array.isArray(items) ? items.map(i => ({ ...i })) : [];
        itemStore.set(id, list);
        const card = baseCard(id);
        if (card) { card.done = list.filter(i => i.done).length; card.total = list.length; }
        checklist.status = "ready";
        render();
      },
      e => {
        if (!alive || !checklist || checklist.token !== token) return;
        checklist.status = "error";
        checklist.error = errMessage(e);
        render();
      },
    );
  }

  function deselect(): void {
    selectedId = null;
    checklist = null;
    checklistToken++;
    renameError = "";
    itemError = "";
    titleInput.value = "";
    itemInput.value = "";
  }

  function renameAction(): void {
    const id = selectedId;
    const title = titleInput.value.trim();
    if (id === null || !title) return;
    renameError = "";
    const op: BoardOp = { kind: "rename", seq: ++seq, id, title };
    boardOps.push(op);
    render();
    api.renameCard(id, title).then(
      res => {
        if (!alive) return;
        boardOps = removeOp(boardOps, op);
        const card = baseCard(id);
        if (card) card.title = res && typeof res.title === "string" ? res.title : title;
        render();
      },
      e => {
        if (!alive) return;
        boardOps = removeOp(boardOps, op);
        if (selectedId === id) renameError = `rename error: ${errMessage(e)}`;
        render();
      },
    );
  }

  function archiveAction(): void {
    const id = selectedId;
    if (id === null) return;
    archiveError = "";
    const op: BoardOp = { kind: "archive", seq: ++seq, id };
    boardOps.push(op);
    deselect();
    render();
    api.archiveCard(id).then(
      () => {
        if (!alive) return;
        boardOps = removeOp(boardOps, op);
        for (const c of COLUMNS) cols[c].cards = cols[c].cards.filter(x => x.id !== id);
        render();
      },
      e => {
        if (!alive) return;
        boardOps = removeOp(boardOps, op);
        archiveError = `archive error: ${errMessage(e)}`;
        render();
      },
    );
  }

  function toggleAction(cardId: number, itemId: number): void {
    const shown = shownItemsFor(cardId);
    const item = shown?.find(i => i.id === itemId);
    if (!item) return;
    const done = !item.done;
    itemError = "";
    const op: ItemOp = { kind: "toggle", seq: ++seq, cardId, itemId, done };
    itemOps.push(op);
    render();
    api.toggleItem(cardId, itemId, done).then(
      res => {
        if (!alive) return;
        itemOps = removeOp(itemOps, op);
        const newDone = res && typeof res.done === "boolean" ? res.done : done;
        const base = itemStore.get(cardId)?.find(i => i.id === itemId);
        if (base && base.done !== newDone) {
          base.done = newDone;
          const card = baseCard(cardId);
          if (card) card.done += newDone ? 1 : -1;
        }
        render();
      },
      e => {
        if (!alive) return;
        itemOps = removeOp(itemOps, op);
        if (selectedId === cardId) itemError = `item error: ${errMessage(e)}`;
        render();
      },
    );
  }

  function addItemAction(): void {
    const cardId = selectedId;
    const text = itemInput.value.trim();
    if (cardId === null || !text || !checklist || checklist.status !== "ready") return;
    itemError = "";
    itemInput.value = "";
    const op: ItemOp = { kind: "additem", seq: ++seq, cardId, text };
    itemOps.push(op);
    render();
    api.addItem(cardId, text).then(
      res => {
        if (!alive) return;
        itemOps = removeOp(itemOps, op);
        const base = itemStore.get(cardId);
        if (base && res && typeof res.id === "number" && !base.some(i => i.id === res.id)) {
          const item: Item = { id: res.id, text: typeof res.text === "string" ? res.text : text, done: !!res.done };
          base.push(item);
          const card = baseCard(cardId);
          if (card) { card.total += 1; if (item.done) card.done += 1; }
        }
        render();
      },
      e => {
        if (!alive) return;
        itemOps = removeOp(itemOps, op);
        if (selectedId === cardId) itemError = `item error: ${errMessage(e)}`;
        render();
      },
    );
  }

  // ---- rendering ----
  function setSlot(slot: HTMLElement, testid: string, text: string): void {
    const cur = slot.firstElementChild as HTMLElement | null;
    if (!text) { if (cur) slot.replaceChildren(); return; }
    if (cur && cur.getAttribute("data-testid") === testid) { if (cur.textContent !== text) cur.textContent = text; return; }
    slot.replaceChildren(el("div", { testid, text, cls: "error" }));
  }

  function render(): void {
    if (!alive) return;
    const shown = shownColumns();
    const wipFull = shown.doing.length >= WIP_LIMIT;

    for (const c of COLUMNS) {
      const st = cols[c];
      const { head, body } = colEls[c];
      head.textContent = st.status === "ready" ? `${COLUMN_NAMES[c]} (${shown[c].length})` : COLUMN_NAMES[c];
      if (st.status === "loading") {
        body.replaceChildren(el("p", { text: "loading", cls: "status" }));
      } else if (st.status === "error") {
        body.replaceChildren(
          el("p", { text: `error: ${st.error}`, cls: "error" }),
          button(`retry-${c}`, "Retry", () => loadColumn(c)),
        );
      } else {
        const list = el("ul", { cls: "cards" });
        const ci = COLUMNS.indexOf(c);
        shown[c].forEach((card, i) => {
          const li = el("li", { cls: "card-row" + (card.id !== null && card.id === selectedId ? " selected" : "") });
          const text = card.id === null
            ? `${card.title} (adding…)`
            : `#${card.id} ${card.title} · ${card.done}/${card.total}`;
          const cardEl = el("div", { testid: "card", text, cls: "card" + (card.adding ? " adding" : "") });
          if (card.id !== null) {
            const id = card.id;
            cardEl.addEventListener("click", () => select(id));
            li.appendChild(cardEl);
            const btns = el("span", { cls: "moves" });
            if (ci > 0) {
              const target = COLUMNS[ci - 1];
              const blocked = cols[target].status !== "ready" || (target === "doing" && wipFull);
              btns.appendChild(button("left", "←", () => move(id, "left"), blocked));
            }
            if (ci < COLUMNS.length - 1) {
              const target = COLUMNS[ci + 1];
              const blocked = cols[target].status !== "ready" || (target === "doing" && wipFull);
              btns.appendChild(button("right", "→", () => move(id, "right"), blocked));
            }
            if (i > 0) btns.appendChild(button("up", "↑", () => move(id, "up")));
            if (i < shown[c].length - 1) btns.appendChild(button("down", "↓", () => move(id, "down")));
            li.appendChild(btns);
          } else {
            li.appendChild(cardEl);
          }
          list.appendChild(li);
        });
        body.replaceChildren(list);
      }
    }
    addCardBtn.disabled = cols.todo.status !== "ready";
    setSlot(addErrorSlot, "add-error", addError);
    setSlot(moveErrorSlot, "move-error", moveError);
    setSlot(archiveErrorSlot, "archive-error", archiveError);

    // detail
    const at = selectedId !== null ? locate(shown, selectedId) : null;
    if (selectedId === null || !at) {
      if (detailShowsSelected) { detail.replaceChildren(emptyDetail); detailShowsSelected = false; }
      return;
    }
    if (!detailShowsSelected) { detail.replaceChildren(selectedDetail); detailShowsSelected = true; }
    detailTitle.textContent = `#${at.card.id} ${at.card.title}`;
    detailColumn.textContent = `in ${COLUMN_NAMES[at.col]}`;
    setSlot(renameErrorSlot, "rename-error", renameError);
    setSlot(itemErrorSlot, "item-error", itemError);

    const cl = checklist;
    if (!cl || cl.status === "loading") {
      checklistEl.replaceChildren(el("p", { text: "loading checklist", cls: "status" }));
      setSlot(progressSlot, "progress", "");
    } else if (cl.status === "error") {
      checklistEl.replaceChildren(el("p", { text: `checklist error: ${cl.error}`, cls: "error" }));
      setSlot(progressSlot, "progress", "");
    } else {
      const items = shownItemsFor(cl.cardId) ?? [];
      const ul = el("ul", { cls: "items" });
      for (const it of items) {
        const li = el("li", { cls: "item-row" });
        const text = `[${it.done ? "x" : " "}] ${it.text}${it.adding ? " (adding…)" : ""}`;
        li.appendChild(el("span", { testid: "item", text }));
        if (it.id !== null) {
          const itemId = it.id;
          li.appendChild(button("toggle", it.done ? "Undo" : "Done", () => toggleAction(cl.cardId, itemId)));
        }
        ul.appendChild(li);
      }
      checklistEl.replaceChildren(ul);
      setSlot(progressSlot, "progress", `${items.filter(i => i.done).length}/${items.length} done`);
    }
    addItemBtn.disabled = cl?.status !== "ready";
  }

  for (const c of COLUMNS) loadColumn(c);
  render();

  return {
    root,
    dispose() { alive = false; },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Archive page

function createArchive(): Page {
  let alive = true;
  let status: "loading" | "error" | "ready" = "loading";
  let error = "";
  let list: Archived[] = [];
  let restoring: number[] = [];
  let restoreError = "";

  const root = el("div", { cls: "archive-page" });
  const listEl = el("div", { testid: "archived", cls: "archived" });
  const errSlot = el("div", { cls: "slot" });
  root.append(el("h2", { text: "Archive" }), listEl, errSlot);

  function restore(id: number): void {
    if (restoring.includes(id)) return;
    restoreError = "";
    restoring.push(id);
    render();
    api.restoreCard(id).then(
      () => {
        if (!alive) return;
        restoring = restoring.filter(x => x !== id);
        list = list.filter(x => x.id !== id);
        render();
      },
      e => {
        if (!alive) return;
        restoring = restoring.filter(x => x !== id);
        restoreError = `restore error: ${errMessage(e)}`;
        render();
      },
    );
  }

  function render(): void {
    if (!alive) return;
    if (status === "loading") listEl.replaceChildren(el("p", { text: "loading archive", cls: "status" }));
    else if (status === "error") listEl.replaceChildren(el("p", { text: `archive error: ${error}`, cls: "error" }));
    else {
      const ul = el("ul");
      for (const a of list) {
        if (restoring.includes(a.id)) continue;
        const id = a.id;
        ul.appendChild(el("li", { cls: "archived-row" }, [
          el("span", { testid: "archived-card", text: `#${a.id} ${a.title}` }),
          button("restore", "Restore", () => restore(id)),
        ]));
      }
      listEl.replaceChildren(ul);
    }
    errSlot.replaceChildren(...(restoreError ? [el("div", { testid: "restore-error", text: restoreError, cls: "error" })] : []));
  }

  render();
  api.fetchArchived().then(
    items => {
      if (!alive) return;
      status = "ready";
      list = Array.isArray(items) ? items.map(x => ({ ...x })) : [];
      render();
    },
    e => {
      if (!alive) return;
      status = "error";
      error = errMessage(e);
      render();
    },
  );

  return { root, dispose() { alive = false; } };
}

// ---------------------------------------------------------------------------------------------------------------------

const STYLE = `
.sb-app { font-family: system-ui, sans-serif; color: #1d1d1f; }
.sb-app nav { display: flex; gap: 8px; margin-bottom: 12px; }
.sb-app nav button[aria-selected="true"] { font-weight: bold; }
.sb-app .board-page { display: grid; grid-template-columns: 1fr 300px; gap: 12px; }
.sb-app .columns { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; grid-column: 1; }
.sb-app .detail { grid-column: 2; grid-row: 1 / span 3; border-left: 1px solid #ddd; padding-left: 12px; }
.sb-app .column { background: #f4f4f6; border-radius: 6px; padding: 8px; min-height: 80px; }
.sb-app .column h2 { font-size: 15px; margin: 0 0 8px; }
.sb-app ul { list-style: none; margin: 0; padding: 0; }
.sb-app .card-row { display: flex; align-items: center; gap: 4px; background: #fff; border: 1px solid #ddd; border-radius: 4px; padding: 4px 6px; margin-bottom: 6px; }
.sb-app .card-row.selected { border-color: #3366cc; }
.sb-app .card { flex: 1; cursor: pointer; }
.sb-app .card.adding { color: #888; }
.sb-app .moves button { padding: 0 4px; }
.sb-app .error { color: #b00020; }
.sb-app .add-card, .sb-app .row { display: flex; gap: 4px; margin: 8px 0; }
.sb-app .item-row, .sb-app .archived-row { display: flex; gap: 8px; align-items: center; margin: 4px 0; }
@media (max-width: 700px) { .sb-app .board-page, .sb-app .columns { grid-template-columns: 1fr; } .sb-app .detail { grid-column: 1; grid-row: auto; border-left: 0; padding-left: 0; } }
`;

export default function mount(root: HTMLElement): void {
  const style = document.createElement("style");
  style.textContent = STYLE;
  const app = el("div", { cls: "sb-app" });
  const pageHost = el("main");
  let current: Page | null = null;
  let currentName: "board" | "archive" | null = null;

  const tabBoard = button("tab-board", "Board", () => open("board"));
  const tabArchive = button("tab-archive", "Archive", () => open("archive"));
  app.append(el("nav", {}, [tabBoard, tabArchive]), pageHost);
  root.replaceChildren(style, app);

  function open(name: "board" | "archive"): void {
    if (current && currentName === name) return;
    if (current) current.dispose();
    current = name === "board" ? createBoard() : createArchive();
    currentName = name;
    tabBoard.setAttribute("aria-selected", String(currentName === "board"));
    tabArchive.setAttribute("aria-selected", String(currentName === "archive"));
    pageHost.replaceChildren(current.root);
  }

  open("board");
}
