// The board page: three columns of cards that move, reorder, rename, add and archive, plus the detail panel.
// A change shows at once and is then sent to the server. A declined change is undone and the page says why.
import * as api from "./api.js";
import type { Column } from "./api.js";
import { errText, h } from "./dom.js";

type Dir = "left" | "right" | "up" | "down";

interface BoardCard {
  id: number | null; // null while the add is still out
  title: string;
  done: number;
  total: number;
  column: Column;
  archived: boolean;
}

interface ChecklistItem {
  id: number | null; // null while the add is still out
  text: string;
  done: boolean;
}

interface ColumnState {
  status: "loading" | "ok" | "error";
  error: string;
  cards: BoardCard[];
}

interface ChecklistState {
  status: "idle" | "loading" | "ok" | "error";
  error: string;
  items: ChecklistItem[];
}

const COLUMNS: Column[] = ["todo", "doing", "done"];
const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

/**
 * Mounts the board page into `root`. Leaving the page means emptying `root` and calling the returned function.
 * @returns discards the page: answers that come later are ignored
 */
export function mountBoard(root: HTMLElement): () => void {
  let alive = true;

  const cols = {} as Record<Column, ColumnState>;
  for (const name of COLUMNS) cols[name] = { status: "loading", error: "", cards: [] };

  const ui: {
    selected: BoardCard | null;
    token: number;
    moveError: string;
    addError: string;
    archiveError: string;
    renameError: string;
    itemError: string;
    checklist: ChecklistState;
  } = {
    selected: null,
    token: 0,
    moveError: "",
    addError: "",
    archiveError: "",
    renameError: "",
    itemError: "",
    checklist: { status: "idle", error: "", items: [] },
  };

  // ---- static DOM, built once so that the inputs keep what the user typed ----
  const moveError = h("p", { class: "notice", "data-testid": "move-error" });
  const archiveError = h("p", { class: "notice", "data-testid": "archive-error" });

  const heads = {} as Record<Column, HTMLElement>;
  const lists = {} as Record<Column, HTMLElement>;
  const addInput = h("input", { type: "text", "data-testid": "new-card", "aria-label": "New card title" });
  const addBtn = h("button", { type: "submit", "data-testid": "add-card" }, "add");
  const addError = h("p", { class: "notice", "data-testid": "add-error" });
  const addForm = h("form", { class: "add-form", on: { submit: onAdd } }, addInput, addBtn, addError);

  const columnEls = COLUMNS.map(name => {
    heads[name] = h("h2", { "data-testid": `head-${name}` });
    lists[name] = h("div", { class: "col-body", "data-testid": `col-${name}` });
    return h("section", { class: "column" }, heads[name], lists[name], name === "todo" ? addForm : null);
  });

  const detailHead = h("div", { class: "detail-head" });
  const renameInput = h("input", { type: "text", "data-testid": "title-input", "aria-label": "Card title" });
  const renameBtn = h("button", { type: "submit", "data-testid": "rename" }, "rename");
  const renameErr = h("p", { class: "notice" });
  const checklistEl = h("div", { "data-testid": "checklist" });
  const progressEl = h("p", { "data-testid": "progress" });
  const itemInput = h("input", { type: "text", "data-testid": "item-input", "aria-label": "New checklist item" });
  const addItemBtn = h("button", { type: "submit", "data-testid": "add-item" }, "add");
  const itemError = h("p", { class: "notice" });
  const detailBody = h("div", { class: "detail-body" },
    h("form", { class: "rename-form", on: { submit: onRename } }, renameInput, renameBtn),
    renameErr,
    h("button", { type: "button", class: "danger", "data-testid": "archive", on: { click: onArchive } }, "archive"),
    checklistEl,
    progressEl,
    h("form", { class: "item-form", on: { submit: onAddItem } }, itemInput, addItemBtn),
    itemError);
  const detail = h("aside", { class: "detail", "data-testid": "detail" }, detailHead, detailBody);

  root.append(h("div", { class: "board" },
    h("div", { class: "notices" }, moveError, archiveError),
    h("div", { class: "columns" }, ...columnEls),
    detail));

  // ---- model helpers ----
  function canEnter(name: Column): boolean {
    return cols[name].status === "ok" && (name !== "doing" || cols.doing.cards.length < WIP_LIMIT);
  }

  function detach(card: BoardCard): void {
    const list = cols[card.column].cards;
    const i = list.indexOf(card);
    if (i >= 0) list.splice(i, 1);
  }

  function attach(name: Column, index: number, card: BoardCard): void {
    const list = cols[name].cards;
    list.splice(Math.min(index, list.length), 0, card);
    card.column = name;
  }

  // ---- loading ----
  function loadColumn(name: Column): void {
    const c = cols[name];
    c.status = "loading";
    c.error = "";
    render();
    api.fetchCards(name).then(cards => {
      if (!alive) return;
      c.cards = cards.map(x => ({ id: x.id, title: x.title, done: x.done, total: x.total, column: name, archived: false }));
      c.status = "ok";
      render();
    }, e => {
      if (!alive) return;
      c.status = "error";
      c.error = errText(e);
      c.cards = [];
      render();
    });
  }

  // ---- moving ----
  function move(card: BoardCard, dir: Dir): void {
    const id = card.id;
    if (id === null || card.archived) return;
    const from = card.column;
    const origin = cols[from].cards.indexOf(card);
    let dest: Column = from;
    let index: number;
    if (dir === "up" || dir === "down") {
      index = dir === "up" ? origin - 1 : origin + 1;
    } else {
      const next = COLUMNS[COLUMNS.indexOf(from) + (dir === "left" ? -1 : 1)];
      if (next === undefined || !canEnter(next)) return;
      dest = next;
      index = cols[dest].cards.length;
    }
    ui.moveError = "";
    detach(card);
    attach(dest, index, card);
    render();
    api.moveCard(id, dest, index).then(() => {}, e => {
      if (!alive) return;
      if (!card.archived) {
        detach(card);
        attach(from, origin, card);
      }
      ui.moveError = `move error: ${errText(e)}`;
      render();
    });
  }

  // ---- adding ----
  function onAdd(e: Event): void {
    e.preventDefault();
    const title = addInput.value.trim();
    if (!title || cols.todo.status !== "ok") return;
    ui.addError = "";
    addInput.value = "";
    const card: BoardCard = { id: null, title, done: 0, total: 0, column: "todo", archived: false };
    attach("todo", cols.todo.cards.length, card);
    render();
    api.addCard("todo", title).then(res => {
      if (!alive) return;
      card.id = res.id;
      render();
    }, err => {
      if (!alive) return;
      detach(card);
      ui.addError = `add error: ${errText(err)}`;
      render();
    });
  }

  // ---- selecting and the detail ----
  function select(card: BoardCard): void {
    const id = card.id;
    if (id === null || card.archived) return;
    ui.selected = card;
    ui.renameError = "";
    ui.itemError = "";
    renameInput.value = "";
    const token = ++ui.token;
    ui.checklist = { status: "loading", error: "", items: [] };
    render();
    api.fetchChecklist(id).then(items => {
      if (!alive || ui.token !== token) return;
      card.done = items.filter(i => i.done).length;
      card.total = items.length;
      ui.checklist = { status: "ok", error: "", items: items.map(i => ({ id: i.id, text: i.text, done: i.done })) };
      render();
    }, e => {
      if (!alive || ui.token !== token) return;
      ui.checklist = { status: "error", error: errText(e), items: [] };
      render();
    });
  }

  function clearSelection(): void {
    ui.selected = null;
    ui.token++;
    ui.renameError = "";
    ui.itemError = "";
    ui.checklist = { status: "idle", error: "", items: [] };
    renameInput.value = "";
  }

  function onRename(e: Event): void {
    e.preventDefault();
    const card = ui.selected;
    const title = renameInput.value.trim();
    if (!card || card.id === null || !title) return;
    const id = card.id;
    ui.renameError = "";
    renameInput.value = "";
    const prev = card.title;
    card.title = title;
    render();
    api.renameCard(id, title).then(() => {}, err => {
      if (!alive) return;
      card.title = prev;
      if (ui.selected === card) ui.renameError = `rename error: ${errText(err)}`;
      render();
    });
  }

  function archive(card: BoardCard): void {
    const id = card.id;
    if (id === null || card.archived) return;
    ui.archiveError = "";
    const column = card.column;
    const index = cols[column].cards.indexOf(card);
    detach(card);
    card.archived = true;
    if (ui.selected === card) clearSelection();
    render();
    api.archiveCard(id).then(() => {}, e => {
      if (!alive) return;
      card.archived = false;
      attach(column, index, card);
      ui.archiveError = `archive error: ${errText(e)}`;
      render();
    });
  }

  function onArchive(): void {
    if (ui.selected) archive(ui.selected);
  }

  // ---- checklist ----
  function toggle(card: BoardCard, item: ChecklistItem): void {
    const cardId = card.id;
    const itemId = item.id;
    if (cardId === null || itemId === null) return;
    ui.itemError = "";
    const now = !item.done;
    const delta = now ? 1 : -1;
    item.done = now;
    card.done += delta;
    render();
    api.toggleItem(cardId, itemId, now).then(() => {}, e => {
      if (!alive) return;
      item.done = !now;
      card.done -= delta;
      if (ui.selected === card) ui.itemError = `item error: ${errText(e)}`;
      render();
    });
  }

  function onAddItem(e: Event): void {
    e.preventDefault();
    const card = ui.selected;
    const text = itemInput.value.trim();
    if (!card || card.id === null || !text || ui.checklist.status !== "ok") return;
    const cardId = card.id;
    ui.itemError = "";
    itemInput.value = "";
    const items = ui.checklist.items;
    const item: ChecklistItem = { id: null, text, done: false };
    items.push(item);
    card.total += 1;
    render();
    api.addItem(cardId, text).then(res => {
      if (!alive) return;
      item.id = res.id;
      render();
    }, err => {
      if (!alive) return;
      const i = items.indexOf(item);
      if (i >= 0) items.splice(i, 1);
      card.total -= 1;
      if (ui.selected === card) ui.itemError = `item error: ${errText(err)}`;
      render();
    });
  }

  // ---- rendering ----
  function cardText(card: BoardCard): string {
    return `#${card.id} ${card.title} · ${card.done}/${card.total}`;
  }

  function moveButton(card: BoardCard, dir: Dir, target: Column | null): HTMLButtonElement {
    return h("button", {
      type: "button",
      "data-testid": dir,
      disabled: target !== null && !canEnter(target),
      on: { click: () => move(card, dir) },
    }, dir);
  }

  function cardRow(name: Column, card: BoardCard, i: number, n: number): HTMLElement {
    const selected = ui.selected === card;
    const idx = COLUMNS.indexOf(name);
    const label = card.id === null
      ? h("div", { class: "card pending", "data-testid": "card" }, `${card.title} (adding…)`)
      : h("button", {
        type: "button",
        class: selected ? "card selected" : "card",
        "data-testid": "card",
        "aria-pressed": String(selected),
        on: { click: () => select(card) },
      }, cardText(card));
    const moves = h("div", { class: "moves" });
    if (card.id !== null) {
      if (idx > 0) moves.append(moveButton(card, "left", COLUMNS[idx - 1]));
      if (idx < COLUMNS.length - 1) moves.append(moveButton(card, "right", COLUMNS[idx + 1]));
      if (i > 0) moves.append(moveButton(card, "up", null));
      if (i < n - 1) moves.append(moveButton(card, "down", null));
    }
    return h("li", { class: "card-row" }, label, moves);
  }

  function renderColumn(name: Column): void {
    const c = cols[name];
    const box = lists[name];
    heads[name].textContent = c.status === "ok" ? `${NAMES[name]} (${c.cards.length})` : NAMES[name];
    box.replaceChildren();
    if (c.status === "loading") {
      box.append(h("p", { class: "status" }, "loading"));
    } else if (c.status === "error") {
      box.append(
        h("p", { class: "status error" }, `error: ${c.error}`),
        h("button", { type: "button", "data-testid": `retry-${name}`, on: { click: () => loadColumn(name) } }, "retry"));
    } else {
      box.append(h("ul", { class: "cards" }, ...c.cards.map((card, i) => cardRow(name, card, i, c.cards.length))));
    }
  }

  function renderChecklist(card: BoardCard): void {
    const cl = ui.checklist;
    checklistEl.replaceChildren();
    if (cl.status === "loading") {
      checklistEl.textContent = "loading checklist";
    } else if (cl.status === "error") {
      checklistEl.textContent = `checklist error: ${cl.error}`;
    } else if (cl.status === "ok") {
      checklistEl.append(h("ul", { class: "items" }, ...cl.items.map(item => h("li", { class: "item" },
        h("span", { "data-testid": "item" },
          `${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`),
        item.id === null ? null : h("button", { type: "button", "data-testid": "toggle", on: { click: () => toggle(card, item) } }, "toggle")))));
    }
    const done = cl.items.filter(i => i.done).length;
    progressEl.textContent = cl.status === "ok" ? `${done}/${cl.items.length} done` : "";
    addItemBtn.disabled = cl.status !== "ok";
  }

  function renderDetail(): void {
    const card = ui.selected;
    detailBody.hidden = !card;
    if (!card) {
      detailHead.textContent = "select a card";
      return;
    }
    detailHead.replaceChildren(
      h("h3", {}, `#${card.id} ${card.title}`),
      h("p", { class: "detail-col" }, `in ${NAMES[card.column]}`));
    renameErr.textContent = ui.renameError;
    itemError.textContent = ui.itemError;
    renderChecklist(card);
  }

  function render(): void {
    for (const name of COLUMNS) renderColumn(name);
    moveError.textContent = ui.moveError;
    archiveError.textContent = ui.archiveError;
    addError.textContent = ui.addError;
    addBtn.disabled = cols.todo.status !== "ok";
    renderDetail();
  }

  // start: the three columns load when the page opens
  for (const name of COLUMNS) loadColumn(name);
  render();
  return () => { alive = false; };
}
