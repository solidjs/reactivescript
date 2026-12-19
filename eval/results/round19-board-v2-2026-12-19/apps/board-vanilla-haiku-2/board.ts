// The board page: three columns of cards, moves, adds, and a detail panel with rename, archive and checklist.
import {
  fetchCards, moveCard, addCard, renameCard, archiveCard, fetchChecklist, toggleItem, addItem,
  type Column, type Card as ApiCard,
} from "./api.js";
import { h, messageOf, type Child } from "./dom.js";

type Dir = "left" | "right" | "up" | "down";
type Status = "loading" | "ok" | "error";

/** A card on the board. `id` is null while its add is still with the server. */
interface BoardCard {
  id: number | null;
  title: string;
  done: number;
  total: number;
}

/** A checklist row. `id` is null while its add is still with the server. */
interface Row {
  id: number | null;
  text: string;
  done: boolean;
}

interface ColState {
  status: Status;
  error: string;
  cards: BoardCard[];
}

interface Checklist {
  status: Status;
  error: string;
  items: Row[];
}

interface Errors {
  move: string;
  add: string;
  archive: string;
  rename: string;
  item: string;
}

interface ColUi {
  head: HTMLHeadingElement;
  status: HTMLDivElement;
  list: HTMLUListElement;
}

interface DetailRefs {
  heading: HTMLHeadingElement;
  column: HTMLParagraphElement;
  titleInput: HTMLInputElement;
  renameError: HTMLParagraphElement;
  checklist: HTMLDivElement;
  progress: HTMLParagraphElement;
  itemError: HTMLParagraphElement;
  itemInput: HTMLInputElement;
  itemForm: HTMLDivElement;
}

const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const ARROWS: Record<Dir, string> = { left: "←", right: "→", up: "↑", down: "↓" };
const WIP_LIMIT = 3;

const freshColumn = (): ColState => ({ status: "loading", error: "", cards: [] });

/** Mount the board page into `root`. Returns the function that stops it. */
export function mountBoard(root: HTMLElement): () => void {
  let alive = true;
  const state: {
    cols: Record<Column, ColState>;
    selected: BoardCard | null;
    checklist: Checklist | null;
    token: number;
    errors: Errors;
  } = {
    cols: { todo: freshColumn(), doing: freshColumn(), done: freshColumn() },
    selected: null,
    checklist: null,
    token: 0, // bumped on each selection and archive, so late checklist answers are dropped
    errors: { move: "", add: "", archive: "", rename: "", item: "" },
  };
  const colUi = {} as Record<Column, ColUi>;
  let refs: DetailRefs | null = null; // the detail panel's elements, rebuilt for each selection

  const addInput = h("input", {
    type: "text",
    "data-testid": "new-card",
    "aria-label": "New card title",
    maxlength: "200",
    on: { keydown: (e: Event) => { if ((e as KeyboardEvent).key === "Enter") onAdd(); } },
  });
  const addButton = h("button", { type: "button", "data-testid": "add-card", text: "Add card", on: { click: () => onAdd() } });
  const addError = h("p", { "data-testid": "add-error", role: "alert", class: "error" });
  const moveError = h("p", { "data-testid": "move-error", role: "alert", class: "error" });
  const archiveError = h("p", { "data-testid": "archive-error", role: "alert", class: "error" });
  const detail = h("aside", { "data-testid": "detail", class: "detail" });

  const columnEls = COLUMNS.map(c => {
    const head = h("h2", { "data-testid": `head-${c}` });
    const status = h("div", { class: "col-status" });
    const list = h("ul", { class: "cards" });
    colUi[c] = { head, status, list };
    const addRow: Child = c === "todo" ? h("div", { class: "add" }, [addInput, addButton, addError]) : null;
    return h("section", { "data-testid": `col-${c}`, class: "column" }, [head, status, list, addRow]);
  });

  root.replaceChildren(h("section", { class: "board" }, [
    h("div", { class: "columns" }, columnEls),
    moveError,
    archiveError,
    detail,
  ]));
  buildDetail();
  for (const c of COLUMNS) load(c);
  render();
  return () => { alive = false; };

  function render(): void {
    if (!alive) return;
    renderColumns();
    moveError.textContent = state.errors.move;
    addError.textContent = state.errors.add;
    archiveError.textContent = state.errors.archive;
    renderDetail();
  }

  function renderColumns(): void {
    const doingFull = state.cols.doing.cards.length >= WIP_LIMIT;
    for (const c of COLUMNS) {
      const col = state.cols[c];
      const ui = colUi[c];
      ui.head.textContent = col.status === "ok" ? `${NAMES[c]} (${col.cards.length})` : NAMES[c];
      const statusNodes: Node[] = col.status === "loading" ? [h("span", { text: "loading" })]
        : col.status === "error" ? [
          h("span", { text: `error: ${col.error}` }),
          h("button", { type: "button", "data-testid": `retry-${c}`, text: "Retry", on: { click: () => load(c) } }),
        ] : [];
      ui.status.replaceChildren(...statusNodes);
      ui.list.replaceChildren(...col.cards.map((card, index) =>
        cardRow(c, card, index, col.cards.length, doingFull)));
    }
  }

  function cardRow(column: Column, card: BoardCard, index: number, count: number, doingFull: boolean): HTMLLIElement {
    const pending = card.id === null;
    const selected = card === state.selected;
    const label = card.id === null
      ? `${card.title} (adding…)`
      : `#${card.id} ${card.title} · ${card.done}/${card.total}`;
    const body = h("button", {
      type: "button",
      "data-testid": "card",
      class: `card${selected ? " selected" : ""}${pending ? " pending" : ""}`,
      text: label,
      on: pending ? undefined : { click: () => select(card) },
    });
    const actions: HTMLButtonElement[] = [];
    if (!pending) {
      // [direction, shown, disabled]: a move with nowhere to go is not shown; entering a full Doing is disabled
      const moves: [Dir, boolean, boolean][] = [
        ["left", column !== "todo", column === "done" && doingFull],
        ["right", column !== "done", column === "todo" && doingFull],
        ["up", index > 0, false],
        ["down", index < count - 1, false],
      ];
      for (const [dir, shown, disabled] of moves) {
        if (!shown) continue;
        actions.push(h("button", {
          type: "button",
          "data-testid": dir,
          "aria-label": `Move ${dir}`,
          class: "move",
          text: ARROWS[dir],
          disabled,
          on: { click: () => move(card, dir) },
        }));
      }
    }
    return h("li", { class: "card-row" }, [body, ...actions]);
  }

  function renderDetail(): void {
    if (!refs || !state.selected || !state.checklist) return;
    const card = state.selected;
    const cl = state.checklist;
    const pos = findCardPosition(card);
    refs.heading.textContent = `#${card.id} ${card.title}`;
    refs.column.textContent = `in ${pos ? NAMES[pos.column] : ""}`;
    refs.renameError.textContent = state.errors.rename;
    refs.itemError.textContent = state.errors.item;

    const nodes: Node[] = cl.status === "loading" ? [h("p", { text: "loading checklist" })]
      : cl.status === "error" ? [h("p", { class: "error", text: `checklist error: ${cl.error}` })]
        : [h("ul", { class: "items" }, cl.items.map(itemRow))];
    refs.checklist.replaceChildren(...nodes);
    const ok = cl.status === "ok";
    refs.itemForm.hidden = !ok;
    refs.progress.textContent = ok ? `${cl.items.filter(i => i.done).length}/${cl.items.length} done` : "";
  }

  function itemRow(item: Row): HTMLLIElement {
    const pending = item.id === null;
    const text = `${item.done ? "[x]" : "[ ]"} ${item.text}${pending ? " (adding…)" : ""}`;
    return h("li", { class: "item" }, [
      h("span", { "data-testid": "item", text }),
      pending ? null : h("button", { type: "button", "data-testid": "toggle", text: "Toggle", on: { click: () => toggle(item) } }),
    ]);
  }

  function buildDetail(): void {
    if (!state.selected) {
      refs = null;
      detail.replaceChildren(h("p", { class: "muted", text: "select a card" }));
      return;
    }
    const titleInput = h("input", {
      type: "text",
      "data-testid": "title-input",
      "aria-label": "Card title",
      maxlength: "200",
      on: { keydown: (e: Event) => { if ((e as KeyboardEvent).key === "Enter") rename(); } },
    });
    const itemInput = h("input", {
      type: "text",
      "data-testid": "item-input",
      "aria-label": "New checklist item",
      maxlength: "500",
      on: { keydown: (e: Event) => { if ((e as KeyboardEvent).key === "Enter") addItemClick(); } },
    });
    const built: DetailRefs = {
      heading: h("h3", { class: "detail-title" }),
      column: h("p", { class: "muted" }),
      titleInput,
      renameError: h("p", { "data-testid": "rename-error", role: "alert", class: "error" }),
      checklist: h("div", { "data-testid": "checklist", class: "checklist" }),
      progress: h("p", { "data-testid": "progress", class: "muted" }),
      itemError: h("p", { "data-testid": "item-error", role: "alert", class: "error" }),
      itemInput,
      itemForm: h("div", { class: "row" }, [
        itemInput,
        h("button", { type: "button", "data-testid": "add-item", text: "Add item", on: { click: () => addItemClick() } }),
      ]),
    };
    refs = built;
    detail.replaceChildren(
      built.heading,
      built.column,
      h("div", { class: "row" }, [
        titleInput,
        h("button", { type: "button", "data-testid": "rename", text: "Rename", on: { click: () => rename() } }),
      ]),
      built.renameError,
      h("button", { type: "button", "data-testid": "archive", text: "Archive", on: { click: () => archive() } }),
      built.checklist,
      built.progress,
      built.itemError,
      built.itemForm,
    );
  }

  function findCardPosition(card: BoardCard): { column: Column; index: number } | null {
    for (const column of COLUMNS) {
      const index = state.cols[column].cards.indexOf(card);
      if (index >= 0) return { column, index };
    }
    return null;
  }

  /** Load one column. Cards already here (added or moved in before the answer) stay, after the server's. */
  function load(c: Column): void {
    const col = state.cols[c];
    col.status = "loading";
    col.error = "";
    render();
    fetchCards(c).then((cards: ApiCard[]) => {
      if (!alive) return;
      const local = col.cards;
      const localIds = new Set(local.flatMap(card => (card.id === null ? [] : [card.id])));
      const fresh: BoardCard[] = cards
        .filter(card => !localIds.has(card.id))
        .map(card => ({ id: card.id, title: card.title, done: card.done, total: card.total }));
      col.cards = [...fresh, ...local];
      col.status = "ok";
      render();
    }, (e: unknown) => {
      if (!alive) return;
      col.status = "error";
      col.error = messageOf(e);
      render();
    });
  }

  function move(card: BoardCard, dir: Dir): void {
    const id = card.id;
    const from = findCardPosition(card);
    if (id === null || !from) return;
    const fromIndex = from.index;
    const fromCards = state.cols[from.column].cards;
    let to: Column = from.column;
    let toIndex: number;
    if (dir === "up" || dir === "down") {
      const j = dir === "up" ? fromIndex - 1 : fromIndex + 1;
      [fromCards[fromIndex], fromCards[j]] = [fromCards[j], fromCards[fromIndex]];
      toIndex = j;
    } else {
      to = COLUMNS[COLUMNS.indexOf(from.column) + (dir === "left" ? -1 : 1)];
      fromCards.splice(fromIndex, 1);
      const toCards = state.cols[to].cards;
      toIndex = toCards.length;
      toCards.push(card);
    }
    state.errors.move = "";
    render();
    moveCard(id, to, toIndex).catch((e: unknown) => {
      if (!alive) return;
      const now = findCardPosition(card);
      // put it back, unless it was archived while the move was out (then it is no longer on the board)
      if (now) {
        state.cols[now.column].cards.splice(now.index, 1);
        const back = state.cols[from.column].cards;
        back.splice(Math.min(fromIndex, back.length), 0, card);
      }
      state.errors.move = `move error: ${messageOf(e)}`;
      render();
    });
  }

  function onAdd(): void {
    const title = addInput.value.trim();
    if (!title) return;
    addInput.value = "";
    state.errors.add = "";
    const card: BoardCard = { id: null, title, done: 0, total: 0 };
    state.cols.todo.cards.push(card);
    render();
    addCard("todo", title).then(created => {
      if (!alive) return;
      card.id = created.id;
      render();
    }, (e: unknown) => {
      if (!alive) return;
      const pos = findCardPosition(card);
      if (pos) state.cols[pos.column].cards.splice(pos.index, 1);
      state.errors.add = `add error: ${messageOf(e)}`;
      render();
    });
  }

  function select(card: BoardCard): void {
    const id = card.id;
    if (id === null || state.selected === card) return;
    const token = ++state.token;
    state.selected = card;
    state.errors.rename = "";
    state.errors.item = "";
    const checklist: Checklist = { status: "loading", error: "", items: [] };
    state.checklist = checklist;
    buildDetail();
    render();
    fetchChecklist(id).then(items => {
      if (!alive || token !== state.token) return;
      checklist.status = "ok";
      checklist.items = items.map(item => ({ id: item.id, text: item.text, done: item.done }));
      render();
    }, (e: unknown) => {
      if (!alive || token !== state.token) return;
      checklist.status = "error";
      checklist.error = messageOf(e);
      render();
    });
  }

  function rename(): void {
    const card = state.selected;
    if (!card || card.id === null || !refs) return;
    const id = card.id;
    const title = refs.titleInput.value.trim();
    if (!title) return;
    refs.titleInput.value = "";
    const previous = card.title;
    card.title = title;
    state.errors.rename = "";
    render();
    renameCard(id, title).catch((e: unknown) => {
      if (!alive) return;
      card.title = previous;
      if (state.selected === card) state.errors.rename = `rename error: ${messageOf(e)}`;
      render();
    });
  }

  function archive(): void {
    const card = state.selected;
    if (!card || card.id === null) return;
    const id = card.id;
    const pos = findCardPosition(card);
    if (!pos) return;
    state.cols[pos.column].cards.splice(pos.index, 1);
    state.selected = null;
    state.checklist = null;
    state.token += 1;
    state.errors.archive = "";
    state.errors.rename = "";
    state.errors.item = "";
    buildDetail();
    render();
    archiveCard(id).catch((e: unknown) => {
      if (!alive) return;
      const list = state.cols[pos.column].cards;
      list.splice(Math.min(pos.index, list.length), 0, card);
      state.errors.archive = `archive error: ${messageOf(e)}`;
      render();
    });
  }

  function toggle(item: Row): void {
    const card = state.selected;
    if (!card || card.id === null || item.id === null) return;
    const cardId = card.id;
    const itemId = item.id;
    const delta = item.done ? -1 : 1;
    item.done = !item.done;
    card.done += delta;
    state.errors.item = "";
    render();
    toggleItem(cardId, itemId, item.done).catch((e: unknown) => {
      if (!alive) return;
      item.done = !item.done;
      card.done -= delta;
      if (state.selected === card) state.errors.item = `item error: ${messageOf(e)}`;
      render();
    });
  }

  function addItemClick(): void {
    const card = state.selected;
    const cl = state.checklist;
    if (!card || card.id === null || !refs || !cl || cl.status !== "ok") return;
    const cardId = card.id;
    const text = refs.itemInput.value.trim();
    if (!text) return;
    refs.itemInput.value = "";
    state.errors.item = "";
    const item: Row = { id: null, text, done: false };
    cl.items.push(item);
    card.total += 1;
    render();
    addItem(cardId, text).then(created => {
      if (!alive) return;
      item.id = created.id;
      render();
    }, (e: unknown) => {
      if (!alive) return;
      const at = cl.items.indexOf(item);
      if (at >= 0) cl.items.splice(at, 1);
      card.total -= 1;
      if (state.selected === card) state.errors.item = `item error: ${messageOf(e)}`;
      render();
    });
  }
}
