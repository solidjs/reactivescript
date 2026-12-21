import { addCard, addItem, archiveCard, fetchCards, fetchChecklist, moveCard, renameCard, toggleItem } from "./api.js";
import type { Column } from "./api.js";
import { h, message } from "./dom.js";
import type { Page } from "./dom.js";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
const NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

/** A card as the board shows it. `id` is null while the server has not yet answered its add. */
interface Card {
  id: number | null;
  title: string;
  done: number;
  total: number;
}

/** A checklist row. `id` is null while the server has not yet answered its add. */
interface Item {
  id: number | null;
  text: string;
  done: boolean;
}

type Status = "loading" | "error" | "ready";
interface ColumnState {
  status: Status;
  error: string;
  cards: Card[];
}
interface ChecklistState {
  status: Status;
  error: string;
  items: Item[];
}

const loadingColumn = (): ColumnState => ({ status: "loading", error: "", cards: [] });

/**
 * The board page. Every change shows at once and is then sent; a declined call puts the
 * screen back the way it was. Calls that land after the page was left are ignored, and so
 * are answers to a column load or a checklist load that has since been superseded.
 */
export class BoardPage implements Page {
  private alive = true;
  private readonly cols: Record<Column, ColumnState> = {
    todo: loadingColumn(),
    doing: loadingColumn(),
    done: loadingColumn(),
  };
  private readonly colGen: Record<Column, number> = { todo: 0, doing: 0, done: 0 };
  private selectedId: number | null = null;
  private selGen = 0;
  private checklist: ChecklistState = { status: "loading", error: "", items: [] };
  private readonly errors = { move: "", add: "", archive: "", rename: "", item: "" };
  private readonly heads = {} as Record<Column, HTMLElement>;
  private readonly bodies = {} as Record<Column, HTMLElement>;

  private readonly newCard = h("input", { testid: "new-card", placeholder: "New card title" });
  private readonly addButton = h("button", { testid: "add-card", type: "submit" }, "Add");
  private readonly addForm = h("form", { class: "inline-form", on: { submit: e => this.onAddCard(e) } }, this.newCard, this.addButton);
  private readonly addError = h("p", { class: "error", testid: "add-error", role: "alert" });
  private readonly moveError = h("p", { class: "error", testid: "move-error", role: "alert" });
  private readonly archiveError = h("p", { class: "error", testid: "archive-error", role: "alert" });

  private readonly detail = h("aside", { class: "detail", testid: "detail" });
  private readonly titleInput = h("input", { testid: "title-input", placeholder: "Rename card" });
  private readonly renameForm = h(
    "form",
    { class: "inline-form", on: { submit: e => this.onRename(e) } },
    this.titleInput,
    h("button", { testid: "rename", type: "submit" }, "Rename"),
  );
  private readonly itemInput = h("input", { testid: "item-input", placeholder: "New checklist item" });
  private readonly itemButton = h("button", { testid: "add-item", type: "submit" }, "Add item");
  private readonly itemForm = h(
    "form",
    { class: "inline-form", on: { submit: e => this.onAddItem(e) } },
    this.itemInput,
    this.itemButton,
  );

  constructor(root: HTMLElement) {
    const columns = COLUMNS.map(col => this.buildColumn(col));
    root.replaceChildren(
      h("div", { class: "board" }, h("div", { class: "columns" }, ...columns), this.moveError, this.archiveError, this.detail),
    );
    this.refresh();
    for (const col of COLUMNS) void this.loadColumn(col);
  }

  dispose(): void {
    this.alive = false;
  }

  // ---- rendering ----

  private buildColumn(col: Column): HTMLElement {
    const head = h("h2", { class: "col-head", testid: `head-${col}` }, NAME[col]);
    const body = h("div", { class: "col-body" });
    this.heads[col] = head;
    this.bodies[col] = body;
    const extra: HTMLElement[] = col === "todo" ? [this.addForm, this.addError] : [];
    return h("section", { class: "column", testid: `col-${col}` }, head, body, ...extra);
  }

  private refresh(): void {
    if (!this.alive) return;
    for (const col of COLUMNS) this.renderColumn(col);
    this.addButton.disabled = this.cols.todo.status !== "ready";
    this.moveError.textContent = this.errors.move;
    this.addError.textContent = this.errors.add;
    this.archiveError.textContent = this.errors.archive;
    this.renderDetail();
  }

  private renderColumn(col: Column): void {
    const state = this.cols[col];
    this.heads[col].textContent = state.status === "ready" ? `${NAME[col]} (${state.cards.length})` : NAME[col];
    const children: Node[] = [];
    if (state.status === "loading") {
      children.push(h("p", { class: "muted" }, "loading"));
    } else if (state.status === "error") {
      children.push(
        h("p", { class: "error" }, `error: ${state.error}`),
        h("button", { type: "button", testid: `retry-${col}`, on: { click: () => void this.loadColumn(col) } }, "retry"),
      );
    } else {
      for (const card of state.cards) children.push(this.cardView(col, card));
    }
    this.bodies[col].replaceChildren(...children);
  }

  private cardView(col: Column, card: Card): HTMLElement {
    const id = card.id;
    const selected = id !== null && id === this.selectedId;
    const text = id === null ? `${card.title} (adding…)` : `#${id} ${card.title} · ${card.done}/${card.total}`;
    const body = h(
      "div",
      {
        class: selected ? "card selected" : "card",
        testid: "card",
        on: { click: () => { if (id !== null) this.select(id); } },
      },
      text,
    );
    const row = h("div", { class: "card-row" }, body);
    if (id !== null) for (const b of this.moveButtons(col, card)) row.append(b);
    return row;
  }

  private moveButtons(col: Column, card: Card): HTMLElement[] {
    const buttons: HTMLElement[] = [];
    const list = this.cols[col].cards;
    const index = list.indexOf(card);
    const ci = COLUMNS.indexOf(col);
    const button = (label: string, enabled: boolean, run: () => void): void => {
      buttons.push(h("button", { type: "button", testid: label, disabled: !enabled, on: { click: run } }, label));
    };
    if (ci > 0) {
      const to = COLUMNS[ci - 1];
      button("left", this.canEnter(to), () => this.shiftColumn(card, to));
    }
    if (ci < COLUMNS.length - 1) {
      const to = COLUMNS[ci + 1];
      button("right", this.canEnter(to), () => this.shiftColumn(card, to));
    }
    if (index > 0) button("up", list[index - 1].id !== null, () => this.swap(card, -1));
    if (index < list.length - 1) button("down", list[index + 1].id !== null, () => this.swap(card, 1));
    return buttons;
  }

  private renderDetail(): void {
    const sel = this.selected();
    this.itemButton.disabled = this.checklist.status !== "ready";
    if (!sel || sel.card.id === null) {
      this.detail.replaceChildren(h("p", { class: "muted" }, "select a card"));
      return;
    }
    const { card, col } = sel;
    const cl = this.checklist;
    const done = cl.items.filter(i => i.done).length;
    const parts: (Node | null)[] = [
      h("h2", {}, `#${card.id} ${card.title}`),
      h("p", {}, `in ${NAME[col]}`),
      this.renameForm,
      this.errors.rename ? h("p", { class: "error", testid: "rename-error", role: "alert" }, this.errors.rename) : null,
      h("h3", {}, "Checklist"),
      this.checklistBox(),
      cl.status === "ready" ? h("p", { testid: "progress" }, `${done}/${cl.items.length} done`) : null,
      this.itemForm,
      this.errors.item ? h("p", { class: "error", testid: "item-error", role: "alert" }, this.errors.item) : null,
      h("button", { type: "button", testid: "archive", class: "danger", on: { click: () => void this.archiveSelected() } }, "Archive"),
    ];
    this.detail.replaceChildren(...parts.filter((p): p is Node => p !== null));
  }

  private checklistBox(): HTMLElement {
    const cl = this.checklist;
    const box = h("div", { testid: "checklist" });
    if (cl.status === "loading") box.textContent = "loading checklist";
    else if (cl.status === "error") box.textContent = `checklist error: ${cl.error}`;
    else box.append(...cl.items.map(item => this.itemRow(item)));
    return box;
  }

  private itemRow(item: Item): HTMLElement {
    const label = `[${item.done ? "x" : " "}] ${item.text}${item.id === null ? " (adding…)" : ""}`;
    const row = h("div", { class: "item-row" }, h("div", { testid: "item" }, label));
    if (item.id !== null) {
      row.append(h("button", { type: "button", testid: "toggle", on: { click: () => void this.toggle(item) } }, "toggle"));
    }
    return row;
  }

  // ---- state helpers ----

  private locate(card: Card): Column | null {
    for (const col of COLUMNS) if (this.cols[col].cards.includes(card)) return col;
    return null;
  }

  private detach(card: Card): void {
    const col = this.locate(card);
    if (!col) return;
    const list = this.cols[col].cards;
    list.splice(list.indexOf(card), 1);
  }

  private insert(col: Column, index: number, card: Card): void {
    const list = this.cols[col].cards;
    list.splice(Math.max(0, Math.min(index, list.length)), 0, card);
  }

  private selected(): { card: Card; col: Column } | null {
    if (this.selectedId === null) return null;
    for (const col of COLUMNS) {
      const card = this.cols[col].cards.find(c => c.id === this.selectedId);
      if (card) return { card, col };
    }
    return null;
  }

  /** Doing takes at most WIP_LIMIT cards, counting moves the server has not answered yet. */
  private canEnter(to: Column): boolean {
    const state = this.cols[to];
    if (state.status !== "ready") return false;
    return to !== "doing" || state.cards.length < WIP_LIMIT;
  }

  // ---- loading ----

  private async loadColumn(col: Column): Promise<void> {
    const gen = ++this.colGen[col];
    this.cols[col] = loadingColumn();
    this.refresh();
    let next: ColumnState;
    try {
      const cards = await fetchCards(col);
      next = { status: "ready", error: "", cards: cards.map(c => ({ id: c.id, title: c.title, done: c.done, total: c.total })) };
    } catch (e) {
      next = { status: "error", error: message(e), cards: [] };
    }
    if (!this.alive || gen !== this.colGen[col]) return;
    this.cols[col] = next;
    this.refresh();
  }

  private async loadChecklist(id: number, gen: number): Promise<void> {
    let next: ChecklistState;
    try {
      const items = await fetchChecklist(id);
      next = {
        status: "ready",
        error: "",
        items: items.map(i => ({ id: i.id, text: i.text, done: i.done })),
      };
    } catch (e) {
      next = { status: "error", error: message(e), items: [] };
    }
    if (!this.alive || gen !== this.selGen) return;
    this.checklist = next;
    this.refresh();
  }

  // ---- selection ----

  private select(id: number | null): void {
    if (id === this.selectedId) return;
    this.selectedId = id;
    this.selGen++;
    this.errors.rename = "";
    this.errors.item = "";
    this.checklist = { status: "loading", error: "", items: [] };
    this.titleInput.value = "";
    this.refresh();
    if (id !== null) void this.loadChecklist(id, this.selGen);
  }

  // ---- moving ----

  private shiftColumn(card: Card, to: Column): void {
    if (card.id === null || !this.canEnter(to)) return;
    void this.moveTo(card, to, this.cols[to].cards.length);
  }

  private swap(card: Card, delta: number): void {
    const col = this.locate(card);
    if (!col) return;
    const list = this.cols[col].cards;
    const j = list.indexOf(card) + delta;
    if (j < 0 || j >= list.length || list[j].id === null) return;
    void this.moveTo(card, col, j);
  }

  private async moveTo(card: Card, to: Column, index: number): Promise<void> {
    const from = this.locate(card);
    if (!from || card.id === null) return;
    const id = card.id;
    const fromIndex = this.cols[from].cards.indexOf(card);
    this.errors.move = "";
    this.detach(card);
    this.insert(to, index, card);
    this.refresh();
    try {
      await moveCard(id, to, index);
    } catch (e) {
      if (!this.alive) return;
      // Put it back, unless it has left the board in the meantime (archived).
      if (this.locate(card)) {
        this.detach(card);
        this.insert(from, fromIndex, card);
      }
      this.errors.move = `move error: ${message(e)}`;
      this.refresh();
    }
  }

  // ---- adding ----

  private onAddCard(e: Event): void {
    e.preventDefault();
    const title = this.newCard.value.trim();
    if (!title || this.cols.todo.status !== "ready") return;
    this.newCard.value = "";
    void this.add(title);
  }

  private async add(title: string): Promise<void> {
    const card: Card = { id: null, title, done: 0, total: 0 };
    this.errors.add = "";
    this.cols.todo.cards.push(card);
    this.refresh();
    try {
      const created = await addCard("todo", title);
      if (!this.alive) return;
      card.id = created.id;
      card.title = created.title;
      this.refresh();
    } catch (e) {
      if (!this.alive) return;
      this.detach(card);
      this.errors.add = `add error: ${message(e)}`;
      this.refresh();
    }
  }

  // ---- renaming and archiving ----

  private onRename(e: Event): void {
    e.preventDefault();
    const sel = this.selected();
    const title = this.titleInput.value.trim();
    if (!sel || !title || sel.card.id === null) return;
    void this.rename(sel.card, sel.card.id, title);
  }

  private async rename(card: Card, id: number, title: string): Promise<void> {
    const previous = card.title;
    this.errors.rename = "";
    card.title = title;
    this.refresh();
    try {
      await renameCard(id, title);
    } catch (e) {
      if (!this.alive) return;
      card.title = previous;
      if (this.selectedId === id) this.errors.rename = `rename error: ${message(e)}`;
      this.refresh();
    }
  }

  private async archiveSelected(): Promise<void> {
    const sel = this.selected();
    if (!sel || sel.card.id === null) return;
    const { card, col } = sel;
    const id = card.id as number;
    const index = this.cols[col].cards.indexOf(card);
    this.errors.archive = "";
    this.detach(card);
    this.select(null);
    this.refresh();
    try {
      await archiveCard(id);
    } catch (e) {
      if (!this.alive) return;
      if (!this.locate(card)) this.insert(col, index, card);
      this.errors.archive = `archive error: ${message(e)}`;
      this.refresh();
    }
  }

  // ---- checklist ----

  private async toggle(item: Item): Promise<void> {
    const sel = this.selected();
    if (!sel || item.id === null) return;
    const cardId = sel.card.id as number;
    const card = sel.card;
    const itemId = item.id;
    const gen = this.selGen;
    const was = item.done;
    const delta = was ? -1 : 1;
    this.errors.item = "";
    item.done = !was;
    card.done += delta;
    this.refresh();
    try {
      await toggleItem(cardId, itemId, !was);
    } catch (e) {
      if (!this.alive) return;
      item.done = was;
      card.done -= delta;
      if (gen === this.selGen) this.errors.item = `item error: ${message(e)}`;
      this.refresh();
    }
  }

  private onAddItem(e: Event): void {
    e.preventDefault();
    const text = this.itemInput.value.trim();
    if (!text || this.checklist.status !== "ready" || this.selectedId === null) return;
    this.itemInput.value = "";
    void this.addItemTo(text);
  }

  private async addItemTo(text: string): Promise<void> {
    const sel = this.selected();
    if (!sel || sel.card.id === null) return;
    const card = sel.card;
    const cardId = sel.card.id;
    const gen = this.selGen;
    const list = this.checklist.items;
    const item: Item = { id: null, text, done: false };
    this.errors.item = "";
    list.push(item);
    card.total += 1;
    this.refresh();
    try {
      const created = await addItem(cardId, text);
      if (!this.alive) return;
      item.id = created.id;
      this.refresh();
    } catch (e) {
      if (!this.alive) return;
      const i = list.indexOf(item);
      if (i >= 0) list.splice(i, 1);
      card.total -= 1;
      if (gen === this.selGen) this.errors.item = `item error: ${message(e)}`;
      this.refresh();
    }
  }
}
