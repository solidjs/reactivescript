import type { BoardModel, Card, Checklist, Column, Columns, Item, Op } from "./model.ts"
import { columns } from "./model.ts"

/** A card as the board shows it. `id` is null while an add is unanswered. */
export interface ShownCard {
  readonly key: string
  readonly id: number | null
  readonly title: string
  readonly done: number
  readonly total: number
}

/** An item as the checklist shows it. `id` is null while an add is unanswered. */
export interface ShownItem {
  readonly key: string
  readonly id: number | null
  readonly text: string
  readonly done: boolean
}

/** Each column's cards as shown, or null while it isn't loaded. */
export type ShownBoard = Record<Column, Array<ShownCard> | null>

const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max))

const locate = <A extends { readonly id: number | null }>(
  cols: Record<Column, Array<A> | null>,
  id: number
): { column: Column; index: number } | undefined => {
  for (const column of columns) {
    const list = cols[column]
    if (list === null) continue
    const index = list.findIndex((card) => card.id === id)
    if (index >= 0) return { column, index }
  }
  return undefined
}

const shownItemsOf = (base: ReadonlyArray<Item>, ops: ReadonlyArray<Op>, cardId: number): Array<ShownItem> => {
  const items: Array<ShownItem> = base.map((item) => ({ key: `i${item.id}`, ...item }))
  for (const op of ops) {
    if (op._tag === "Toggle" && op.cardId === cardId) {
      const index = items.findIndex((item) => item.id === op.itemId)
      if (index >= 0) items[index] = { ...items[index]!, done: op.done }
    } else if (op._tag === "AddItem" && op.cardId === cardId) {
      if (op.added === null) {
        items.push({ key: `n${op.opId}`, id: null, text: op.text, done: false })
      } else if (!items.some((item) => item.id === op.added!.id)) {
        items.push({ key: `i${op.added.id}`, ...op.added })
      }
    }
  }
  return items
}

const checklistOf = (model: BoardModel, cardId: number): Checklist | undefined =>
  model.checklists.find((list) => list.cardId === cardId)

/** The selected card's checklist as shown. */
export const shownItems = (model: BoardModel, cardId: number): Array<ShownItem> =>
  shownItemsOf(checklistOf(model, cardId)?.items ?? [], model.ops, cardId)

const countOf = (items: ReadonlyArray<{ readonly done: boolean }>) => ({
  done: items.filter((item) => item.done).length,
  total: items.length
})

/** The board as shown: the server's columns with every unsettled write laid over them. */
export const shownBoard = (model: BoardModel): ShownBoard => {
  const cols: ShownBoard = { todo: null, doing: null, done: null }
  for (const column of columns) {
    const state = model.columns[column]
    if (state._tag === "Loaded") cols[column] = state.cards.map((card) => ({ key: `c${card.id}`, ...card }))
  }
  const touched = new Set<number>()
  for (const op of model.ops) {
    switch (op._tag) {
      case "Move": {
        const from = locate(cols, op.id)
        const target = cols[op.column]
        if (from === undefined || target === null) break
        const [card] = cols[from.column]!.splice(from.index, 1)
        target.splice(clamp(op.index, target.length), 0, card!)
        break
      }
      case "Add": {
        const todo = cols.todo
        if (todo === null) break
        if (op.added === null) {
          todo.push({ key: `n${op.opId}`, id: null, title: op.title, done: 0, total: 0 })
        } else if (locate(cols, op.added.id) === undefined) {
          todo.push({ key: `c${op.added.id}`, ...op.added, done: 0, total: 0 })
        }
        break
      }
      case "Archive": {
        const at = locate(cols, op.id)
        if (at !== undefined) cols[at.column]!.splice(at.index, 1)
        break
      }
      case "Rename": {
        const at = locate(cols, op.id)
        if (at !== undefined) {
          const list = cols[at.column]!
          list[at.index] = { ...list[at.index]!, title: op.title }
        }
        break
      }
      case "Toggle":
      case "AddItem":
        touched.add(op.cardId)
        break
    }
  }
  // A card whose checklist has unsettled writes counts them too.
  for (const cardId of touched) {
    const list = checklistOf(model, cardId)
    const at = locate(cols, cardId)
    if (list === undefined || at === undefined) continue
    const base = countOf(list.items)
    const shown = countOf(shownItemsOf(list.items, model.ops, cardId))
    const cards = cols[at.column]!
    const card = cards[at.index]!
    cards[at.index] = {
      ...card,
      done: card.done + shown.done - base.done,
      total: card.total + shown.total - base.total
    }
  }
  return cols
}

export const findShown = (board: ShownBoard, id: number): { column: Column; index: number; card: ShownCard } | undefined => {
  const at = locate(board, id)
  return at === undefined ? undefined : { ...at, card: board[at.column]![at.index]! }
}

// Server state updates, used when a confirmed write is folded in.

const rebuild = (cols: Columns, lists: Record<Column, Array<Card> | null>): Columns => ({
  todo: lists.todo === null ? cols.todo : { _tag: "Loaded", cards: lists.todo },
  doing: lists.doing === null ? cols.doing : { _tag: "Loaded", cards: lists.doing },
  done: lists.done === null ? cols.done : { _tag: "Loaded", cards: lists.done }
})

const editColumns = (cols: Columns, f: (lists: Record<Column, Array<Card> | null>) => void): Columns => {
  const lists: Record<Column, Array<Card> | null> = { todo: null, doing: null, done: null }
  for (const column of columns) {
    const state = cols[column]
    if (state._tag === "Loaded") lists[column] = [...state.cards]
  }
  f(lists)
  return rebuild(cols, lists)
}

const setChecklist = (lists: ReadonlyArray<Checklist>, cardId: number, items: ReadonlyArray<Item>) => [
  ...lists.filter((list) => list.cardId !== cardId),
  { cardId, items }
]

const adjustCard = (cols: Columns, cardId: number, dDone: number, dTotal: number): Columns =>
  editColumns(cols, (lists) => {
    const at = locate(lists, cardId)
    if (at === undefined) return
    const list = lists[at.column]!
    const card = list[at.index]!
    list[at.index] = { ...card, done: card.done + dDone, total: card.total + dTotal }
  })

const applyToServer = (model: BoardModel, op: Op): BoardModel => {
  switch (op._tag) {
    case "Move":
      return {
        ...model,
        columns: editColumns(model.columns, (lists) => {
          const from = locate(lists, op.id)
          const target = lists[op.column]
          if (from === undefined || target === null) return
          const [card] = lists[from.column]!.splice(from.index, 1)
          target.splice(clamp(op.index, target.length), 0, card!)
        })
      }
    case "Add":
      return op.added === null ? model : {
        ...model,
        columns: editColumns(model.columns, (lists) => {
          if (lists.todo !== null && locate(lists, op.added!.id) === undefined) {
            lists.todo.push({ ...op.added!, done: 0, total: 0 })
          }
        })
      }
    case "Archive":
      return {
        ...model,
        columns: editColumns(model.columns, (lists) => {
          const at = locate(lists, op.id)
          if (at !== undefined) lists[at.column]!.splice(at.index, 1)
        })
      }
    case "Rename":
      return {
        ...model,
        columns: editColumns(model.columns, (lists) => {
          const at = locate(lists, op.id)
          if (at !== undefined) {
            const list = lists[at.column]!
            list[at.index] = { ...list[at.index]!, title: op.title }
          }
        })
      }
    case "Toggle": {
      const list = checklistOf(model, op.cardId)
      const item = list?.items.find((item) => item.id === op.itemId)
      if (list === undefined || item === undefined || item.done === op.done) return model
      return {
        ...model,
        checklists: setChecklist(
          model.checklists,
          op.cardId,
          list.items.map((i) => i.id === op.itemId ? { ...i, done: op.done } : i)
        ),
        columns: adjustCard(model.columns, op.cardId, op.done ? 1 : -1, 0)
      }
    }
    case "AddItem": {
      const list = checklistOf(model, op.cardId)
      if (op.added === null || list === undefined || list.items.some((item) => item.id === op.added!.id)) return model
      return {
        ...model,
        checklists: setChecklist(model.checklists, op.cardId, [...list.items, op.added]),
        columns: adjustCard(model.columns, op.cardId, op.added.done ? 1 : 0, 1)
      }
    }
  }
}

const isSettled = (op: Op): boolean => {
  switch (op._tag) {
    case "Add":
    case "AddItem":
      return op.added !== null
    default:
      return op.confirmed
  }
}

/** Folds the confirmed writes at the head of the list into the server state. */
const fold = (model: BoardModel): BoardModel => {
  let next = model
  while (next.ops.length > 0 && isSettled(next.ops[0]!)) {
    const [op, ...rest] = next.ops
    next = applyToServer({ ...next, ops: rest }, op!)
  }
  return next
}

/** The server accepted a write: keep it shown, with what the server answered. */
export const confirm = (model: BoardModel, opId: number, f: (op: Op) => Op): BoardModel =>
  fold({ ...model, ops: model.ops.map((op) => op.opId === opId ? f(op) : op) })

/** The server declined a write: stop showing it. */
export const drop = (model: BoardModel, opId: number): BoardModel =>
  fold({ ...model, ops: model.ops.filter((op) => op.opId !== opId) })

export const findOp = (model: BoardModel, opId: number): Op | undefined => model.ops.find((op) => op.opId === opId)

/** A checklist answer: keep it, and let the card's count follow it. */
export const receiveChecklist = (model: BoardModel, cardId: number, items: ReadonlyArray<Item>): BoardModel => {
  const count = countOf(items)
  return {
    ...model,
    checklists: setChecklist(model.checklists, cardId, items),
    columns: editColumns(model.columns, (lists) => {
      const at = locate(lists, cardId)
      if (at === undefined) return
      const list = lists[at.column]!
      list[at.index] = { ...list[at.index]!, ...count }
    })
  }
}

export const progressOf = countOf
