// The board's Model and the pure functions that derive what it shows.
//
// What the server last said lives in the column states, the checklist and
// `itemBase`. Every write the user starts is an op in `ops`, in the order it
// was started. The screen is the server's data with every op laid over it, so
// a declined op is simply dropped and the rest stay applied. An accepted op is
// marked `confirmed` and folded into the server's data once every op before
// it has settled, so ops always apply in the order they were started.
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Card, Column, COLUMNS, Item } from "./backend.ts"

export const ColState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Ready: { cards: Schema.Array(Card) }
})
export type ColState = typeof ColState.Type

export const Op = UiSchema.TaggedEnum({
  Move: { opId: Schema.Number, confirmed: Schema.Boolean, cardId: Schema.Number, to: Column, index: Schema.Number },
  Add: { opId: Schema.Number, confirmed: Schema.Boolean, title: Schema.String, cardId: Schema.NullOr(Schema.Number) },
  Rename: { opId: Schema.Number, confirmed: Schema.Boolean, cardId: Schema.Number, title: Schema.String },
  Archive: { opId: Schema.Number, confirmed: Schema.Boolean, cardId: Schema.Number },
  Toggle: {
    opId: Schema.Number,
    confirmed: Schema.Boolean,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
    from: Schema.Boolean
  },
  AddItem: {
    opId: Schema.Number,
    confirmed: Schema.Boolean,
    cardId: Schema.Number,
    text: Schema.String,
    item: Schema.NullOr(Item)
  }
})
export type Op = typeof Op.Type

export const Checklist = UiSchema.TaggedEnum({
  None: {},
  Loading: { cardId: Schema.Number },
  Failed: { cardId: Schema.Number, message: Schema.String },
  Ready: { cardId: Schema.Number, items: Schema.Array(Item) }
})
export type Checklist = typeof Checklist.Type

export const ItemDone = Schema.Struct({ cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean })
export type ItemDone = typeof ItemDone.Type

export const Requests = Schema.Struct({ todo: Schema.Number, doing: Schema.Number, done: Schema.Number })

export const BoardModel = Schema.Struct({
  cols: Schema.Struct({ todo: ColState, doing: ColState, done: ColState }),
  // The latest fetch of each column; older answers are ignored.
  req: Requests,
  ops: Schema.Array(Op),
  nextOp: Schema.Number,
  // Counts accepted writes. A refresh asked before a write was accepted may
  // predate it, so its answer is dropped.
  epoch: Schema.Number,
  // A write settled since the last refresh: refresh once nothing is out.
  dirty: Schema.Boolean,
  newCard: Schema.String,
  titleInput: Schema.String,
  itemInput: Schema.String,
  moveError: Schema.NullOr(Schema.String),
  addError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  itemError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Number),
  checklist: Checklist,
  clReq: Schema.Number,
  // Each item's done flag as the server last said, for every checklist seen.
  itemBase: Schema.Array(ItemDone)
})
export type BoardModel = typeof BoardModel.Type

// ---------------------------------------------------------------------------
// Folding ops over the server's data

export interface Row {
  readonly key: string
  readonly id: number | null
  readonly title: string
  readonly done: number
  readonly total: number
}

export interface ItemRow {
  readonly key: string
  readonly id: number | null
  readonly text: string
  readonly done: boolean
}

interface World {
  cols: Record<Column, Array<Row> | null>
  items: Map<string, boolean>
  checklist: { cardId: number; items: Array<ItemRow> } | null
}

const itemKey = (cardId: number, itemId: number) => `${cardId}:${itemId}`

const findCard = (w: World, id: number): { column: Column; index: number } | null => {
  for (const column of COLUMNS) {
    const rows = w.cols[column]
    if (rows === null) continue
    const index = rows.findIndex((row) => row.id === id)
    if (index >= 0) return { column, index }
  }
  return null
}

const updateCard = (w: World, id: number, f: (row: Row) => Row) => {
  const at = findCard(w, id)
  if (at === null) return
  const rows = w.cols[at.column]!
  rows[at.index] = f(rows[at.index]!)
}

/** Rows that the server knows: every row but the cards still being added. */
export const realCount = (rows: ReadonlyArray<Row>) => rows.filter((row) => row.id !== null).length

const applyOp = (w: World, op: Op): void => {
  switch (op._tag) {
    case "Move": {
      const at = findCard(w, op.cardId)
      const target = w.cols[op.to]
      if (at === null || target === null) return
      const [row] = w.cols[at.column]!.splice(at.index, 1)
      const real = realCount(target)
      const index = Math.max(0, Math.min(op.index, real))
      // Cards being added stay below the cards the server knows.
      const positions = target.map((r, i) => (r.id === null ? -1 : i)).filter((i) => i >= 0)
      const insertAt = index < positions.length ? positions[index]! : (positions.length === 0 ? 0 : positions[positions.length - 1]! + 1)
      target.splice(insertAt, 0, row!)
      return
    }
    case "Add": {
      if (op.cardId !== null && findCard(w, op.cardId) !== null) return
      const todo = w.cols.todo
      if (todo === null) return
      todo.push({ key: `add-${op.opId}`, id: op.cardId, title: op.title, done: 0, total: 0 })
      return
    }
    case "Rename":
      updateCard(w, op.cardId, (row) => ({ ...row, title: op.title }))
      return
    case "Archive": {
      const at = findCard(w, op.cardId)
      if (at !== null) w.cols[at.column]!.splice(at.index, 1)
      return
    }
    case "Toggle": {
      const key = itemKey(op.cardId, op.itemId)
      const previous = w.items.get(key) ?? op.from
      if (previous !== op.done) {
        updateCard(w, op.cardId, (row) => ({ ...row, done: Math.max(0, row.done + (op.done ? 1 : -1)) }))
      }
      w.items.set(key, op.done)
      if (w.checklist !== null && w.checklist.cardId === op.cardId) {
        w.checklist.items = w.checklist.items.map((item) => item.id === op.itemId ? { ...item, done: op.done } : item)
      }
      return
    }
    case "AddItem": {
      if (op.item !== null && w.items.has(itemKey(op.cardId, op.item.id))) return
      updateCard(w, op.cardId, (row) => ({ ...row, total: row.total + 1 }))
      if (op.item !== null) w.items.set(itemKey(op.cardId, op.item.id), op.item.done)
      if (w.checklist !== null && w.checklist.cardId === op.cardId) {
        w.checklist.items.push({
          key: `add-${op.opId}`,
          id: op.item?.id ?? null,
          text: op.item?.text ?? op.text,
          done: op.item?.done ?? false
        })
      }
      return
    }
  }
}

const baseWorld = (m: BoardModel): World => {
  const cols = {} as Record<Column, Array<Row> | null>
  for (const column of COLUMNS) {
    const state = m.cols[column]
    cols[column] = state._tag === "Ready"
      ? state.cards.map((card) => ({ key: `c-${card.id}`, ...card }))
      : null
  }
  const items = new Map<string, boolean>()
  for (const entry of m.itemBase) items.set(itemKey(entry.cardId, entry.itemId), entry.done)
  const checklist = m.checklist._tag === "Ready"
    ? { cardId: m.checklist.cardId, items: m.checklist.items.map((item) => ({ key: `i-${item.id}`, ...item })) }
    : null
  return { cols, items, checklist }
}

export interface Shown {
  readonly cols: Record<Column, ReadonlyArray<Row> | null>
  readonly checklist: { readonly cardId: number; readonly items: ReadonlyArray<ItemRow> } | null
}

/** The board as the user sees it: the server's data with every op laid over it. */
export const shown = (m: BoardModel): Shown => {
  const w = baseWorld(m)
  for (const op of m.ops) applyOp(w, op)
  return w
}

export const locate = (s: Shown, id: number): { column: Column; index: number; row: Row } | null => {
  for (const column of COLUMNS) {
    const rows = s.cols[column]
    if (rows === null) continue
    const index = rows.findIndex((row) => row.id === id)
    if (index >= 0) return { column, index, row: rows[index]! }
  }
  return null
}

/** Folds the leading confirmed ops into the server's data. */
export const collapse = (m: BoardModel): BoardModel => {
  let n = 0
  while (n < m.ops.length && m.ops[n]!.confirmed) n++
  if (n === 0) return m
  const w = baseWorld(m)
  for (const op of m.ops.slice(0, n)) applyOp(w, op)
  const cols = { ...m.cols }
  for (const column of COLUMNS) {
    const rows = w.cols[column]
    if (rows !== null) {
      cols[column] = ColState.Ready({
        cards: rows.filter((row) => row.id !== null).map((row) => ({
          id: row.id!,
          title: row.title,
          done: row.done,
          total: row.total
        }))
      })
    }
  }
  const itemBase: Array<ItemDone> = []
  for (const [key, done] of w.items) {
    const [cardId, itemId] = key.split(":").map(Number)
    itemBase.push({ cardId: cardId!, itemId: itemId!, done })
  }
  const checklist = w.checklist !== null && m.checklist._tag === "Ready"
    ? Checklist.Ready({
      cardId: w.checklist.cardId,
      items: w.checklist.items.filter((item) => item.id !== null).map((item) => ({
        id: item.id!,
        text: item.text,
        done: item.done
      }))
    })
    : m.checklist
  return { ...m, cols, itemBase, checklist, ops: m.ops.slice(n) }
}

export const replaceOp = (m: BoardModel, opId: number, f: (op: Op) => Op): BoardModel => ({
  ...m,
  ops: m.ops.map((op) => (op.opId === opId ? f(op) : op))
})

export const dropOp = (m: BoardModel, opId: number): BoardModel => ({
  ...m,
  ops: m.ops.filter((op) => op.opId !== opId)
})

export const findOp = (m: BoardModel, opId: number): Op | undefined => m.ops.find((op) => op.opId === opId)

/** The new itemBase after a checklist of `cardId` arrives. */
export const withItems = (base: ReadonlyArray<ItemDone>, cardId: number, items: ReadonlyArray<Item>) => [
  ...base.filter((entry) => entry.cardId !== cardId),
  ...items.map((item) => ({ cardId, itemId: item.id, done: item.done }))
]
