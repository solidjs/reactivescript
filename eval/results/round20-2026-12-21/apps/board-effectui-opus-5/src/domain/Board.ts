import { Schema } from "effect"
import { UiSchema } from "effect/ui"

export const Column = Schema.Literals(["todo", "doing", "done"])
export type Column = typeof Column.Type

export const columns: ReadonlyArray<Column> = ["todo", "doing", "done"]

export const columnName: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" }

export const Card = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
export type Card = typeof Card.Type

export const Item = Schema.Struct({ id: Schema.Number, text: Schema.String, done: Schema.Boolean })
export type Item = typeof Item.Type

export const Archived = Schema.Struct({ id: Schema.Number, title: Schema.String })
export type Archived = typeof Archived.Type

/** A write the board has issued and not yet folded into what the server last said. */
export const WriteState = Schema.Literals(["pending", "accepted"])

export const Op = UiSchema.TaggedEnum({
  Move: { opId: Schema.Number, state: WriteState, cardId: Schema.Number, to: Column, index: Schema.Number },
  Add: { opId: Schema.Number, state: WriteState, title: Schema.String, cardId: Schema.NullOr(Schema.Number) },
  Rename: { opId: Schema.Number, state: WriteState, cardId: Schema.Number, title: Schema.String },
  Archive: { opId: Schema.Number, state: WriteState, cardId: Schema.Number },
  Toggle: {
    opId: Schema.Number,
    state: WriteState,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
    // The item's state just before this toggle, with the writes before it applied.
    from: Schema.Boolean
  },
  AddItem: {
    opId: Schema.Number,
    state: WriteState,
    cardId: Schema.Number,
    text: Schema.String,
    itemId: Schema.NullOr(Schema.Number)
  }
})
export type Op = typeof Op.Type

// ---------------------------------------------------------------------------
// What the board shows: what the server last said with the writes still out
// laid over it, in the order they were issued. A declined write simply drops
// out of the list, so it undoes only itself.

export interface ShownCard {
  readonly key: string
  /** `null` while an added card waits for its id. */
  readonly id: number | null
  readonly title: string
  readonly done: number
  readonly total: number
}

export type Lists = Record<Column, ReadonlyArray<ShownCard> | null>

const shown = (card: Card): ShownCard => ({ key: `c${card.id}`, ...card })

const locate = (lists: Lists, id: number): { column: Column; index: number } | undefined => {
  for (const column of columns) {
    const list = lists[column]
    if (list === null) continue
    const index = list.findIndex((card) => card.id === id)
    if (index >= 0) return { column, index }
  }
  return undefined
}

export const findCard = (lists: Lists, id: number):
  | { readonly column: Column; readonly index: number; readonly card: ShownCard }
  | undefined =>
{
  const at = locate(lists, id)
  return at === undefined ? undefined : { ...at, card: lists[at.column]![at.index]! }
}

const mapCard = (lists: Lists, id: number, f: (card: ShownCard) => ShownCard): Lists => {
  const at = locate(lists, id)
  if (at === undefined) return lists
  const list = lists[at.column]!.slice()
  list[at.index] = f(list[at.index]!)
  return { ...lists, [at.column]: list }
}

export const applyToBoard = (lists: Lists, op: Op): Lists => {
  switch (op._tag) {
    case "Move": {
      const at = locate(lists, op.cardId)
      const target = lists[op.to]
      if (at === undefined || target === null) return lists
      const card = lists[at.column]![at.index]!
      const next: Record<Column, ReadonlyArray<ShownCard> | null> = { ...lists }
      next[at.column] = lists[at.column]!.filter((_, i) => i !== at.index)
      const into = next[op.to]!.slice()
      into.splice(Math.max(0, Math.min(op.index, into.length)), 0, card)
      next[op.to] = into
      return next
    }
    case "Add": {
      const todo = lists.todo
      if (todo === null) return lists
      return {
        ...lists,
        todo: [...todo, { key: `a${op.opId}`, id: op.cardId, title: op.title, done: 0, total: 0 }]
      }
    }
    case "Rename":
      return mapCard(lists, op.cardId, (card) => ({ ...card, title: op.title }))
    case "Archive": {
      const at = locate(lists, op.cardId)
      if (at === undefined) return lists
      return { ...lists, [at.column]: lists[at.column]!.filter((_, i) => i !== at.index) }
    }
    case "Toggle":
      return mapCard(lists, op.cardId, (card) => ({
        ...card,
        done: card.done + (op.done ? 1 : 0) - (op.from ? 1 : 0)
      }))
    case "AddItem":
      return mapCard(lists, op.cardId, (card) => ({ ...card, total: card.total + 1 }))
  }
}

export const boardOf = (base: Record<Column, ReadonlyArray<Card> | null>, ops: ReadonlyArray<Op>): Lists => {
  let lists: Lists = {
    todo: base.todo === null ? null : base.todo.map(shown),
    doing: base.doing === null ? null : base.doing.map(shown),
    done: base.done === null ? null : base.done.map(shown)
  }
  for (const op of ops) lists = applyToBoard(lists, op)
  return lists
}

/** Folds an accepted write into one column's base. */
export const foldIntoBoard = (
  base: Record<Column, ReadonlyArray<Card> | null>,
  op: Op
): Record<Column, ReadonlyArray<Card> | null> => {
  const lists = boardOf(base, [op])
  const back = (list: ReadonlyArray<ShownCard> | null): ReadonlyArray<Card> | null =>
    list === null ? null : list.flatMap((card) =>
      card.id === null ? [] : [{ id: card.id, title: card.title, done: card.done, total: card.total }]
    )
  return { todo: back(lists.todo), doing: back(lists.doing), done: back(lists.done) }
}

export interface ShownItem {
  readonly key: string
  readonly id: number | null
  readonly text: string
  readonly done: boolean
}

export const applyToChecklist = (
  cardId: number,
  items: ReadonlyArray<ShownItem>,
  op: Op
): ReadonlyArray<ShownItem> => {
  if (op._tag === "Toggle" && op.cardId === cardId) {
    return items.map((item) => item.id === op.itemId ? { ...item, done: op.done } : item)
  }
  if (op._tag === "AddItem" && op.cardId === cardId) {
    return [...items, { key: `a${op.opId}`, id: op.itemId, text: op.text, done: false }]
  }
  return items
}

export const checklistOf = (
  cardId: number,
  base: ReadonlyArray<Item>,
  ops: ReadonlyArray<Op>
): ReadonlyArray<ShownItem> => {
  let items: ReadonlyArray<ShownItem> = base.map((item) => ({ key: `i${item.id}`, ...item }))
  for (const op of ops) items = applyToChecklist(cardId, items, op)
  return items
}

export const foldIntoChecklist = (cardId: number, base: ReadonlyArray<Item>, op: Op): ReadonlyArray<Item> =>
  checklistOf(cardId, base, [op]).flatMap((item) =>
    item.id === null ? [] : [{ id: item.id, text: item.text, done: item.done }]
  )
