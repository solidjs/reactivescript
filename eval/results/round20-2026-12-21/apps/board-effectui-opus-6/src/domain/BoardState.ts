import { Schema } from "effect"
import { Card, Column, Item } from "./Board.ts"

// The board keeps what the server last said (the base) apart from the writes
// still out (the ops). The screen is the base with the ops laid over it, in
// the order they were made. A declined write is dropped from the ops, so only
// its own change goes back; an accepted one is folded into the base.

export const LoadStatus = Schema.Literals(["loading", "error", "ready"])
export type LoadStatus = typeof LoadStatus.Type

export const ColumnState = Schema.Struct({
  status: LoadStatus,
  error: Schema.String,
  cards: Schema.Array(Card),
  // The fetch whose answer is current; older answers are dropped.
  gen: Schema.Number
})
export type ColumnState = typeof ColumnState.Type

export const ChecklistState = Schema.Struct({
  cardId: Schema.Number,
  status: LoadStatus,
  error: Schema.String,
  items: Schema.Array(Item),
  gen: Schema.Number
})
export type ChecklistState = typeof ChecklistState.Type

export const Op = Schema.Union([
  Schema.TaggedStruct("Move", { opId: Schema.Number, id: Schema.Number, column: Column, index: Schema.Number }),
  Schema.TaggedStruct("Add", { opId: Schema.Number, title: Schema.String }),
  Schema.TaggedStruct("Rename", { opId: Schema.Number, id: Schema.Number, title: Schema.String }),
  Schema.TaggedStruct("Archive", { opId: Schema.Number, id: Schema.Number }),
  Schema.TaggedStruct("Toggle", {
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
    // The item as shown when it was clicked, for when its checklist isn't loaded.
    before: Schema.Boolean
  }),
  Schema.TaggedStruct("AddItem", { opId: Schema.Number, cardId: Schema.Number, text: Schema.String })
])
export type Op = typeof Op.Type

export interface ShownCard {
  readonly key: string
  readonly id: number | null
  readonly title: string
  readonly done: number
  readonly total: number
}

export interface ShownItem {
  readonly key: string
  readonly id: number | null
  readonly text: string
  readonly done: boolean
}

export type Columns<A> = { readonly todo: A; readonly doing: A; readonly done: A }

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

const locate = <C extends { readonly id: number | null }>(
  cols: Columns<ReadonlyArray<C>>,
  id: number
): { column: Column; index: number } | null => {
  for (const column of ["todo", "doing", "done"] as const) {
    const index = cols[column].findIndex((c) => c.id === id)
    if (index >= 0) return { column, index }
  }
  return null
}

const mapCard = <C extends { readonly id: number | null }>(
  cols: Columns<ReadonlyArray<C>>,
  id: number,
  f: (card: C) => C
): Columns<ReadonlyArray<C>> => {
  const at = locate(cols, id)
  if (at === null) return cols
  return { ...cols, [at.column]: cols[at.column].map((c) => c.id === id ? f(c) : c) }
}

/** Moves card `id` to `index` of `column`, wherever it is now. */
export const moveIn = <C extends { readonly id: number | null }>(
  cols: Columns<ReadonlyArray<C>>,
  id: number,
  column: Column,
  index: number
): Columns<ReadonlyArray<C>> => {
  const at = locate(cols, id)
  if (at === null) return cols
  const card = cols[at.column][at.index]!
  const next: Record<Column, Array<C>> = { todo: [...cols.todo], doing: [...cols.doing], done: [...cols.done] }
  next[at.column].splice(at.index, 1)
  next[column].splice(clamp(index, 0, next[column].length), 0, card)
  return next
}

const removeIn = <C extends { readonly id: number | null }>(
  cols: Columns<ReadonlyArray<C>>,
  id: number
): Columns<ReadonlyArray<C>> => {
  const at = locate(cols, id)
  if (at === null) return cols
  return { ...cols, [at.column]: cols[at.column].filter((c) => c.id !== id) }
}

/** The loaded checklist, if any: what the server last said about one card's items. */
export interface BaseChecklist {
  readonly cardId: number
  readonly items: ReadonlyArray<Item>
}

const baseDone = (checklist: BaseChecklist | null, cardId: number, itemId: number): boolean | undefined =>
  checklist !== null && checklist.cardId === cardId
    ? checklist.items.find((i) => i.id === itemId)?.done
    : undefined

/** By how much a toggle changes its card's done count, given the item's state before it. */
const toggleDelta = (before: boolean, done: boolean) => before === done ? 0 : done ? 1 : -1

/** The board as shown: the base with every write still out laid over it. */
export const shownColumns = (
  base: Columns<ReadonlyArray<Card>>,
  ops: ReadonlyArray<Op>,
  checklist: BaseChecklist | null
): Columns<ReadonlyArray<ShownCard>> => {
  const itemState = new Map<string, boolean>()
  let cols: Columns<ReadonlyArray<ShownCard>> = {
    todo: base.todo.map((c) => ({ ...c, key: `c${c.id}` })),
    doing: base.doing.map((c) => ({ ...c, key: `c${c.id}` })),
    done: base.done.map((c) => ({ ...c, key: `c${c.id}` }))
  }
  for (const op of ops) {
    switch (op._tag) {
      case "Move":
        cols = moveIn(cols, op.id, op.column, op.index)
        break
      case "Add":
        cols = { ...cols, todo: [...cols.todo, { key: `new${op.opId}`, id: null, title: op.title, done: 0, total: 0 }] }
        break
      case "Rename":
        cols = mapCard(cols, op.id, (c) => ({ ...c, title: op.title }))
        break
      case "Archive":
        cols = removeIn(cols, op.id)
        break
      case "Toggle": {
        const key = `${op.cardId}:${op.itemId}`
        const before = itemState.get(key) ?? baseDone(checklist, op.cardId, op.itemId) ?? op.before
        itemState.set(key, op.done)
        const delta = toggleDelta(before, op.done)
        cols = mapCard(cols, op.cardId, (c) => ({ ...c, done: clamp(c.done + delta, 0, c.total) }))
        break
      }
      case "AddItem":
        cols = mapCard(cols, op.cardId, (c) => ({ ...c, total: c.total + 1 }))
        break
    }
  }
  return cols
}

/** A card's checklist as shown: its loaded items with that card's writes laid over them. */
export const shownItems = (
  items: ReadonlyArray<Item>,
  cardId: number,
  ops: ReadonlyArray<Op>
): ReadonlyArray<ShownItem> => {
  let shown: ReadonlyArray<ShownItem> = items.map((i) => ({ ...i, key: `i${i.id}` }))
  for (const op of ops) {
    if (op._tag === "Toggle" && op.cardId === cardId) {
      shown = shown.map((i) => i.id === op.itemId ? { ...i, done: op.done } : i)
    } else if (op._tag === "AddItem" && op.cardId === cardId) {
      shown = [...shown, { key: `new${op.opId}`, id: null, text: op.text, done: false }]
    }
  }
  return shown
}

/** Folds an accepted write into what the server last said. */
export const confirmCard = (
  base: Columns<ReadonlyArray<Card>>,
  op: Op,
  checklist: BaseChecklist | null,
  answer: { readonly id?: number | undefined; readonly title?: string | undefined; readonly index?: number | undefined }
): Columns<ReadonlyArray<Card>> => {
  switch (op._tag) {
    case "Move":
      return moveIn(base, op.id, op.column, answer.index ?? op.index)
    case "Add": {
      const id = answer.id
      if (id === undefined || locate(base, id) !== null) return base
      return { ...base, todo: [...base.todo, { id, title: answer.title ?? op.title, done: 0, total: 0 }] }
    }
    case "Rename":
      return mapCard(base, op.id, (c) => ({ ...c, title: answer.title ?? op.title }))
    case "Archive":
      return removeIn(base, op.id)
    case "Toggle": {
      const delta = toggleDelta(baseDone(checklist, op.cardId, op.itemId) ?? op.before, op.done)
      return mapCard(base, op.cardId, (c) => ({ ...c, done: clamp(c.done + delta, 0, c.total) }))
    }
    case "AddItem":
      return mapCard(base, op.cardId, (c) => ({ ...c, total: c.total + 1 }))
  }
}

export const cardLabel = (card: ShownCard): string =>
  card.id === null ? `${card.title} (adding…)` : `#${card.id} ${card.title} · ${card.done}/${card.total}`

export const itemLabel = (item: ShownItem): string =>
  `[${item.done ? "x" : " "}] ${item.text}${item.id === null ? " (adding…)" : ""}`
