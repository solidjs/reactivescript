import type { Card, Column, Item } from "./api";

export const COLUMNS: readonly Column[] = ["todo", "doing", "done"];
export const COLUMN_NAME: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
export const DOING_LIMIT = 3;

/** a card as the board shows it; `id` is null while its add is still in the air */
export type VCard = { key: string; id: number | null; title: string; done: number; total: number };
/** a checklist item as the detail shows it; `id` is null while its add is still in the air */
export type VItem = { key: string; id: number | null; text: string; done: boolean };
export type View = { columns: Record<Column, VCard[]>; items: Record<number, VItem[]> };

/** a write to the server; `key` names it on the page while it is pending */
export type OpBody =
  | { kind: "move"; id: number; column: Column; index: number }
  | { kind: "rename"; id: number; title: string }
  | { kind: "archive"; id: number }
  | { kind: "add"; title: string; id?: number }
  | { kind: "toggle"; cardId: number; itemId: number; done: boolean }
  | { kind: "addItem"; cardId: number; text: string; id?: number }
  | { kind: "restore"; id: number };
export type Op = OpBody & { key: number };

export type ErrorSlot = "move" | "add" | "rename" | "archive" | "item";
export type Errors = Partial<Record<ErrorSlot, string>>;

export const emptyView = (): View => ({ columns: { todo: [], doing: [], done: [] }, items: {} });

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function slotOf(kind: Op["kind"]): ErrorSlot | undefined {
  switch (kind) {
    case "move":
      return "move";
    case "add":
      return "add";
    case "rename":
      return "rename";
    case "archive":
      return "archive";
    case "toggle":
    case "addItem":
      return "item";
    case "restore":
      return undefined;
  }
}

export function clearErrors(errors: Errors, slots: ErrorSlot[]): Errors {
  const next: Errors = { ...errors };
  for (const slot of slots) delete next[slot];
  return next;
}

const toCard = (c: Card): VCard => ({ key: `c${c.id}`, id: c.id, title: c.title, done: c.done, total: c.total });
const toItem = (i: Item): VItem => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done });

/** a card's counts follow its checklist whenever the checklist is known */
function recount(v: View): View {
  const columns = { todo: [], doing: [], done: [] } as Record<Column, VCard[]>;
  for (const col of COLUMNS) {
    columns[col] = v.columns[col].map((c) => {
      const items = c.id === null ? undefined : v.items[c.id];
      if (!items) return c;
      return { ...c, done: items.filter((i) => i.done).length, total: items.length };
    });
  }
  return { ...v, columns };
}

function withItems(v: View, cardId: number, change: (items: VItem[]) => VItem[]): View {
  return recount({ ...v, items: { ...v.items, [cardId]: change(v.items[cardId] ?? []) } });
}

export function findCard(v: View, id: number): { column: Column; card: VCard } | undefined {
  for (const column of COLUMNS) {
    const card = v.columns[column].find((c) => c.id === id);
    if (card) return { column, card };
  }
  return undefined;
}

/** one write applied to a view: used both for the pending overlay and for settled writes */
export function apply(v: View, op: Op): View {
  switch (op.kind) {
    case "move": {
      const found = findCard(v, op.id);
      if (!found) return v;
      const columns = { ...v.columns, [found.column]: v.columns[found.column].filter((c) => c.id !== op.id) };
      const target = columns[op.column];
      const at = Math.min(Math.max(op.index, 0), target.length);
      columns[op.column] = [...target.slice(0, at), found.card, ...target.slice(at)];
      return recount({ ...v, columns });
    }
    case "rename": {
      const columns = { todo: [], doing: [], done: [] } as Record<Column, VCard[]>;
      for (const col of COLUMNS) {
        columns[col] = v.columns[col].map((c) => (c.id === op.id ? { ...c, title: op.title } : c));
      }
      return { ...v, columns };
    }
    case "archive": {
      const columns = { todo: [], doing: [], done: [] } as Record<Column, VCard[]>;
      for (const col of COLUMNS) columns[col] = v.columns[col].filter((c) => c.id !== op.id);
      return { ...v, columns };
    }
    case "add":
      return {
        ...v,
        columns: {
          ...v.columns,
          todo: [...v.columns.todo, { key: `o${op.key}`, id: op.id ?? null, title: op.title, done: 0, total: 0 }],
        },
      };
    case "toggle":
      return withItems(v, op.cardId, (items) =>
        items.map((i) => (i.id === op.itemId ? { ...i, done: op.done } : i)),
      );
    case "addItem":
      return withItems(v, op.cardId, (items) => [
        ...items,
        { key: `o${op.key}`, id: op.id ?? null, text: op.text, done: false },
      ]);
    case "restore":
      return v;
  }
}

/** the view with every pending write laid over the server's last answer */
export function project(base: View, ops: Op[]): View {
  return ops.reduce((v, op) => apply(v, op), base);
}

/** the op as the server settled it: adds and item adds learn their id */
export function settled(op: Op, output: unknown): Op {
  if (op.kind === "add" || op.kind === "addItem") return { ...op, id: (output as { id: number }).id };
  return op;
}

export function setColumn(v: View, col: Column, cards: Card[]): View {
  return recount({ ...v, columns: { ...v.columns, [col]: cards.map(toCard) } });
}

export function setItems(v: View, cardId: number, items: Item[]): View {
  return recount({ ...v, items: { ...v.items, [cardId]: items.map(toItem) } });
}
