import { Schema } from "effect"

// The Schemas of the board's state and the pure functions over it.
//
// The Model keeps what the server last said (`cols`, `checklist`) apart from
// the writes still in flight (`ops`). What the page shows is the server's
// state with every pending write laid over it, in the order they were made.
// A declined write is dropped from `ops`, so only its own effect goes back,
// whatever else happened meanwhile. An accepted write is folded into the
// server state.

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

export const LoadStatus = Schema.Literals(["loading", "failed", "loaded"])

export const ColState = Schema.Struct({
  status: LoadStatus,
  message: Schema.String,
  cards: Schema.Array(Card),
  // The request whose answer this column takes. Older answers are dropped.
  gen: Schema.Number
})
export type ColState = typeof ColState.Type

export const Cols = Schema.Struct({ todo: ColState, doing: ColState, done: ColState })
export type Cols = typeof Cols.Type

export const Checklist = Schema.Struct({
  cardId: Schema.Number,
  status: LoadStatus,
  message: Schema.String,
  items: Schema.Array(Item),
  gen: Schema.Number
})
export type Checklist = typeof Checklist.Type

export const Op = Schema.Union([
  Schema.TaggedStruct("Move", { opId: Schema.Number, cardId: Schema.Number, column: Column, index: Schema.Number }),
  Schema.TaggedStruct("Add", { opId: Schema.Number, title: Schema.String }),
  Schema.TaggedStruct("Archive", { opId: Schema.Number, cardId: Schema.Number }),
  Schema.TaggedStruct("Rename", { opId: Schema.Number, cardId: Schema.Number, title: Schema.String }),
  Schema.TaggedStruct("Toggle", {
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean
  }),
  Schema.TaggedStruct("AddItem", { opId: Schema.Number, cardId: Schema.Number, text: Schema.String })
])
export type Op = typeof Op.Type

export const CardError = Schema.NullOr(Schema.Struct({ cardId: Schema.Number, message: Schema.String }))

export const BoardModel = Schema.Struct({
  cols: Cols,
  ops: Schema.Array(Op),
  nextOpId: Schema.Number,
  // Something was written since the columns were last asked for.
  boardStale: Schema.Boolean,
  checklistStale: Schema.Boolean,
  selected: Schema.NullOr(Schema.Number),
  checklist: Schema.NullOr(Checklist),
  checklistGen: Schema.Number,
  newCard: Schema.String,
  titleInput: Schema.String,
  itemInput: Schema.String,
  moveError: Schema.NullOr(Schema.String),
  addError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String),
  renameError: CardError,
  itemError: CardError
})
export type BoardModel = typeof BoardModel.Type

// What the board shows.

export interface ShownCard {
  readonly key: string
  readonly id: number | null
  readonly title: string
  readonly done: number
  readonly total: number
}
export type ShownBoard = Record<Column, Array<ShownCard> | null>

const removeCard = (board: ShownBoard, id: number): ShownCard | undefined => {
  for (const column of columns) {
    const cards = board[column]
    if (cards === null) continue
    const index = cards.findIndex((card) => card.id === id)
    if (index >= 0) return cards.splice(index, 1)[0]
  }
  return undefined
}

const updateCard = (board: ShownBoard, id: number, f: (card: ShownCard) => ShownCard) => {
  for (const column of columns) {
    const cards = board[column]
    if (cards === null) continue
    const index = cards.findIndex((card) => card.id === id)
    if (index >= 0) cards[index] = f(cards[index]!)
  }
}

const moveIn = <C extends { readonly id: number | null }>(
  board: Record<Column, Array<C> | null>,
  id: number,
  column: Column,
  index: number
) => {
  const target = board[column]
  if (target === null) return
  let card: C | undefined
  for (const c of columns) {
    const cards = board[c]
    if (cards === null) continue
    const at = cards.findIndex((x) => x.id === id)
    if (at >= 0) card = cards.splice(at, 1)[0]
  }
  if (card === undefined) return
  target.splice(Math.max(0, Math.min(index, target.length)), 0, card)
}

export const shownBoard = (model: BoardModel): ShownBoard => {
  const board: ShownBoard = { todo: null, doing: null, done: null }
  for (const column of columns) {
    const state = model.cols[column]
    if (state.status === "loaded") {
      board[column] = state.cards.map((card) => ({ key: `c${card.id}`, ...card }))
    }
  }
  for (const op of model.ops) {
    switch (op._tag) {
      case "Move":
        moveIn(board, op.cardId, op.column, op.index)
        break
      case "Add":
        board.todo?.push({ key: `a${op.opId}`, id: null, title: op.title, done: 0, total: 0 })
        break
      case "Archive":
        removeCard(board, op.cardId)
        break
      case "Rename":
        updateCard(board, op.cardId, (card) => ({ ...card, title: op.title }))
        break
      case "Toggle":
        updateCard(board, op.cardId, (card) => ({ ...card, done: Math.max(0, card.done + (op.done ? 1 : -1)) }))
        break
      case "AddItem":
        updateCard(board, op.cardId, (card) => ({ ...card, total: card.total + 1 }))
        break
    }
  }
  return board
}

export const findCard = (board: ShownBoard, id: number): { column: Column; index: number; card: ShownCard } | null => {
  for (const column of columns) {
    const cards = board[column]
    if (cards === null) continue
    const index = cards.findIndex((card) => card.id === id)
    if (index >= 0) return { column, index, card: cards[index]! }
  }
  return null
}

export interface ShownItem {
  readonly key: string
  readonly id: number | null
  readonly text: string
  readonly done: boolean
}

export const shownItems = (model: BoardModel): Array<ShownItem> | null => {
  const checklist = model.checklist
  if (checklist === null || checklist.status !== "loaded") return null
  const items: Array<ShownItem> = checklist.items.map((item) => ({ key: `i${item.id}`, ...item }))
  for (const op of model.ops) {
    if (op._tag === "Toggle" && op.cardId === checklist.cardId) {
      const at = items.findIndex((item) => item.id === op.itemId)
      if (at >= 0) items[at] = { ...items[at]!, done: op.done }
    } else if (op._tag === "AddItem" && op.cardId === checklist.cardId) {
      items.push({ key: `n${op.opId}`, id: null, text: op.text, done: false })
    }
  }
  return items
}

// What the server said back for an accepted write.
export interface Accepted {
  readonly id: number | null
  readonly text: string | null
}

const mapLoaded = (cols: Cols, f: (column: Column, cards: Array<Card>) => Array<Card>): Cols => {
  const next = { ...cols }
  for (const column of columns) {
    const state = cols[column]
    if (state.status === "loaded") next[column] = { ...state, cards: f(column, [...state.cards]) }
  }
  return next
}

const mapCard = (cols: Cols, id: number, f: (card: Card) => Card): Cols =>
  mapLoaded(cols, (_, cards) => cards.map((card) => card.id === id ? f(card) : card))

// Fold an accepted write into what the server last said.
export const acceptInto = (model: BoardModel, op: Op, accepted: Accepted): Pick<BoardModel, "cols" | "checklist"> => {
  const { checklist } = model
  switch (op._tag) {
    case "Move": {
      const board: Record<Column, Array<Card> | null> = {
        todo: model.cols.todo.status === "loaded" ? [...model.cols.todo.cards] : null,
        doing: model.cols.doing.status === "loaded" ? [...model.cols.doing.cards] : null,
        done: model.cols.done.status === "loaded" ? [...model.cols.done.cards] : null
      }
      moveIn(board, op.cardId, op.column, op.index)
      return { cols: mapLoaded(model.cols, (column, cards) => board[column] ?? cards), checklist }
    }
    case "Add": {
      if (accepted.id === null) return { cols: model.cols, checklist }
      const card: Card = { id: accepted.id, title: accepted.text ?? op.title, done: 0, total: 0 }
      return {
        cols: mapLoaded(
          model.cols,
          (column, cards) =>
            column === "todo" && !cards.some((c) => c.id === card.id) ? [...cards, card] : cards
        ),
        checklist
      }
    }
    case "Archive":
      return { cols: mapLoaded(model.cols, (_, cards) => cards.filter((card) => card.id !== op.cardId)), checklist }
    case "Rename":
      return { cols: mapCard(model.cols, op.cardId, (card) => ({ ...card, title: accepted.text ?? op.title })), checklist }
    case "Toggle": {
      let delta = op.done ? 1 : -1
      let nextChecklist = checklist
      if (checklist !== null && checklist.cardId === op.cardId && checklist.status === "loaded") {
        const item = checklist.items.find((i) => i.id === op.itemId)
        if (item !== undefined) {
          delta = (op.done ? 1 : 0) - (item.done ? 1 : 0)
          nextChecklist = {
            ...checklist,
            items: checklist.items.map((i) => i.id === op.itemId ? { ...i, done: op.done } : i)
          }
        }
      }
      return {
        cols: mapCard(model.cols, op.cardId, (card) => ({ ...card, done: Math.max(0, card.done + delta) })),
        checklist: nextChecklist
      }
    }
    case "AddItem": {
      let nextChecklist = checklist
      if (
        accepted.id !== null && checklist !== null && checklist.cardId === op.cardId &&
        checklist.status === "loaded" && !checklist.items.some((i) => i.id === accepted.id)
      ) {
        nextChecklist = {
          ...checklist,
          items: [...checklist.items, { id: accepted.id, text: accepted.text ?? op.text, done: false }]
        }
      }
      return {
        cols: mapCard(model.cols, op.cardId, (card) => ({ ...card, total: card.total + 1 })),
        checklist: nextChecklist
      }
    }
  }
}
