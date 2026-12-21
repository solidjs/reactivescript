import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BoardApi, Card, Column, COLUMN_NAMES, COLUMNS, isColumn, Item } from "./BoardApi.ts"

// ---------------------------------------------------------------------------
// Messages

export const BoardPageMessage = UiSchema.TaggedEnum({
  ClickedRetry: { column: Column },
  ClickedMove: { id: Schema.Number, direction: Schema.Literals(["left", "right", "up", "down"]) },
  UpdatedNewCard: { value: Schema.String },
  ClickedAddCard: {},
  ClickedCard: { id: Schema.Number },
  UpdatedTitleInput: { value: Schema.String },
  ClickedRename: {},
  ClickedArchive: {},
  ClickedToggle: { itemId: Schema.Number },
  UpdatedItemInput: { value: Schema.String },
  ClickedAddItem: {},

  SucceededFetchCards: { column: Column, seq: Schema.Number, gen: Schema.Number, cards: Schema.Array(Card) },
  FailedFetchCards: { column: Column, seq: Schema.Number, reason: Schema.String },
  SucceededMoveCard: { opId: Schema.Number, column: Schema.String, index: Schema.Number },
  FailedMoveCard: { opId: Schema.Number, reason: Schema.String },
  SucceededAddCard: { opId: Schema.Number, id: Schema.Number, title: Schema.String },
  FailedAddCard: { opId: Schema.Number, reason: Schema.String },
  SucceededRenameCard: { opId: Schema.Number, title: Schema.String },
  FailedRenameCard: { opId: Schema.Number, reason: Schema.String },
  SucceededArchiveCard: { opId: Schema.Number },
  FailedArchiveCard: { opId: Schema.Number, reason: Schema.String },
  SucceededFetchChecklist: { cardId: Schema.Number, seq: Schema.Number, gen: Schema.Number, items: Schema.Array(Item) },
  FailedFetchChecklist: { cardId: Schema.Number, seq: Schema.Number, reason: Schema.String },
  SucceededToggleItem: { opId: Schema.Number, done: Schema.Boolean },
  FailedToggleItem: { opId: Schema.Number, reason: Schema.String },
  SucceededAddItem: { opId: Schema.Number, item: Item },
  FailedAddItem: { opId: Schema.Number, reason: Schema.String }
})
type BoardPageMessage = typeof BoardPageMessage.Type

// ---------------------------------------------------------------------------
// Commands

const M = BoardPageMessage

class FetchCards extends Command.Service<FetchCards>()("board/FetchCards", {
  args: { column: Column, seq: Schema.Number, gen: Schema.Number },
  success: BoardPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ column, seq, gen }) =>
      api.fetchCards(column).pipe(Effect.match({
        onSuccess: (cards) => M.SucceededFetchCards({ column, seq, gen, cards }),
        onFailure: (reason) => M.FailedFetchCards({ column, seq, reason })
      }))
  }))
}

class MoveCard extends Command.Service<MoveCard>()("board/MoveCard", {
  args: { opId: Schema.Number, id: Schema.Number, column: Column, index: Schema.Number },
  success: BoardPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, id, column, index }) =>
      api.moveCard(id, column, index).pipe(Effect.match({
        onSuccess: (r) => M.SucceededMoveCard({ opId, column: String(r?.column ?? column), index: Number(r?.index ?? index) }),
        onFailure: (reason) => M.FailedMoveCard({ opId, reason })
      }))
  }))
}

class AddCard extends Command.Service<AddCard>()("board/AddCard", {
  args: { opId: Schema.Number, title: Schema.String },
  success: BoardPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, title }) =>
      api.addCard("todo", title).pipe(Effect.match({
        onSuccess: (r) => M.SucceededAddCard({ opId, id: r.id, title: typeof r.title === "string" ? r.title : title }),
        onFailure: (reason) => M.FailedAddCard({ opId, reason })
      }))
  }))
}

class RenameCard extends Command.Service<RenameCard>()("board/RenameCard", {
  args: { opId: Schema.Number, id: Schema.Number, title: Schema.String },
  success: BoardPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, id, title }) =>
      api.renameCard(id, title).pipe(Effect.match({
        onSuccess: (r) => M.SucceededRenameCard({ opId, title: typeof r?.title === "string" ? r.title : title }),
        onFailure: (reason) => M.FailedRenameCard({ opId, reason })
      }))
  }))
}

class ArchiveCard extends Command.Service<ArchiveCard>()("board/ArchiveCard", {
  args: { opId: Schema.Number, id: Schema.Number },
  success: BoardPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, id }) =>
      api.archiveCard(id).pipe(Effect.match({
        onSuccess: () => M.SucceededArchiveCard({ opId }),
        onFailure: (reason) => M.FailedArchiveCard({ opId, reason })
      }))
  }))
}

class FetchChecklist extends Command.Service<FetchChecklist>()("board/FetchChecklist", {
  args: { cardId: Schema.Number, seq: Schema.Number, gen: Schema.Number },
  success: BoardPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ cardId, seq, gen }) =>
      api.fetchChecklist(cardId).pipe(Effect.match({
        onSuccess: (items) => M.SucceededFetchChecklist({ cardId, seq, gen, items }),
        onFailure: (reason) => M.FailedFetchChecklist({ cardId, seq, reason })
      }))
  }))
}

class ToggleItem extends Command.Service<ToggleItem>()("board/ToggleItem", {
  args: { opId: Schema.Number, cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean },
  success: BoardPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, cardId, itemId, done }) =>
      api.toggleItem(cardId, itemId, done).pipe(Effect.match({
        onSuccess: (r) => M.SucceededToggleItem({ opId, done: typeof r?.done === "boolean" ? r.done : done }),
        onFailure: (reason) => M.FailedToggleItem({ opId, reason })
      }))
  }))
}

class AddItem extends Command.Service<AddItem>()("board/AddItem", {
  args: { opId: Schema.Number, cardId: Schema.Number, text: Schema.String },
  success: BoardPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, cardId, text }) =>
      api.addItem(cardId, text).pipe(Effect.match({
        onSuccess: (item) => M.SucceededAddItem({ opId, item }),
        onFailure: (reason) => M.FailedAddItem({ opId, reason })
      }))
  }))
}

type Cmd =
  | ReturnType<typeof FetchCards.make>
  | ReturnType<typeof MoveCard.make>
  | ReturnType<typeof AddCard.make>
  | ReturnType<typeof RenameCard.make>
  | ReturnType<typeof ArchiveCard.make>
  | ReturnType<typeof FetchChecklist.make>
  | ReturnType<typeof ToggleItem.make>
  | ReturnType<typeof AddItem.make>

// ---------------------------------------------------------------------------
// Model
//
// The Model keeps what the server last said (`cols`, `checklist.items`) apart
// from the writes still out (`ops`). The screen is the server's state with the
// pending writes laid over it, so a declined write is undone by dropping it,
// whatever else happened meanwhile, and an accepted one is folded into the
// server's state.

const Op = UiSchema.TaggedEnum({
  Move: { opId: Schema.Number, cardId: Schema.Number, to: Column, index: Schema.Number, from: Column },
  Add: { opId: Schema.Number, title: Schema.String },
  Rename: { opId: Schema.Number, cardId: Schema.Number, title: Schema.String },
  Archive: { opId: Schema.Number, cardId: Schema.Number },
  Toggle: { opId: Schema.Number, cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean },
  AddItem: { opId: Schema.Number, cardId: Schema.Number, text: Schema.String }
})
type Op = typeof Op.Type

const ColState = Schema.Struct({
  status: Schema.Literals(["loading", "error", "ready"]),
  error: Schema.String,
  cards: Schema.Array(Card),
  // the latest fetch asked; older answers are ignored
  seq: Schema.Number,
  // bumped by each accepted write touching the column; an answer to a fetch
  // asked before it may predate the write, so it is asked again
  gen: Schema.Number,
  // a write touched it: fetch it again once no write is out
  dirty: Schema.Boolean
})
type ColState = typeof ColState.Type

const Checklist = Schema.Struct({
  cardId: Schema.Number,
  status: Schema.Literals(["loading", "error", "ready"]),
  error: Schema.String,
  items: Schema.Array(Item),
  seq: Schema.Number,
  gen: Schema.Number,
  dirty: Schema.Boolean
})
type Checklist = typeof Checklist.Type

const ItemBase = Schema.Struct({ cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean })
type ItemBase = typeof ItemBase.Type

const BoardPageModel = Schema.Struct({
  cols: Schema.Struct({ todo: ColState, doing: ColState, done: ColState }),
  ops: Schema.Array(Op),
  // the server's done state of items with toggles still out
  itemBase: Schema.Array(ItemBase),
  nextId: Schema.Number,
  newCard: Schema.String,
  moveError: Schema.NullOr(Schema.String),
  addError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String),
  selected: Schema.NullOr(Schema.Number),
  titleInput: Schema.String,
  itemInput: Schema.String,
  renameError: Schema.NullOr(Schema.String),
  itemError: Schema.NullOr(Schema.String),
  checklist: Schema.NullOr(Checklist)
})
type Model = typeof BoardPageModel.Type
type Cols = Model["cols"]

// ---------------------------------------------------------------------------
// The screen: the server's state with the pending writes over it

interface ShownCard {
  readonly id: number | null
  readonly title: string
  readonly done: number
  readonly total: number
  readonly opId: number | null
}
type Shown = Record<Column, Array<ShownCard>>

const itemKey = (cardId: number, itemId: number) => `${cardId}:${itemId}`

const shownColumns = (m: Model): Shown => {
  const out: Shown = { todo: [], doing: [], done: [] }
  for (const c of COLUMNS) {
    out[c] = m.cols[c].status === "ready" ? m.cols[c].cards.map((card) => ({ ...card, opId: null })) : []
  }
  const find = (id: number): [Column, number] | undefined => {
    for (const c of COLUMNS) {
      const i = out[c].findIndex((card) => card.id === id)
      if (i >= 0) return [c, i]
    }
    return undefined
  }
  const edit = (id: number, f: (card: ShownCard) => ShownCard) => {
    const at = find(id)
    if (at) out[at[0]][at[1]] = f(out[at[0]][at[1]]!)
  }
  // the last pending toggle of each item decides what it shows
  const toggles = new Map<string, Op & { _tag: "Toggle" }>()
  for (const op of m.ops) {
    switch (op._tag) {
      case "Move": {
        const at = find(op.cardId)
        if (!at || m.cols[op.to].status !== "ready") break
        const [card] = out[at[0]].splice(at[1], 1)
        const target = out[op.to]
        target.splice(Math.max(0, Math.min(op.index, target.length)), 0, card!)
        break
      }
      case "Add":
        out.todo.push({ id: null, title: op.title, done: 0, total: 0, opId: op.opId })
        break
      case "Rename":
        edit(op.cardId, (card) => ({ ...card, title: op.title }))
        break
      case "Archive": {
        const at = find(op.cardId)
        if (at) out[at[0]].splice(at[1], 1)
        break
      }
      case "Toggle":
        toggles.set(itemKey(op.cardId, op.itemId), op)
        break
      case "AddItem":
        edit(op.cardId, (card) => ({ ...card, total: card.total + 1 }))
        break
    }
  }
  for (const op of toggles.values()) {
    const base = m.itemBase.find((b) => b.cardId === op.cardId && b.itemId === op.itemId)
    if (!base || base.done === op.done) continue
    const delta = op.done ? 1 : -1
    edit(op.cardId, (card) => ({ ...card, done: Math.max(0, Math.min(card.total, card.done + delta)) }))
  }
  return out
}

interface ShownItem {
  readonly id: number | null
  readonly text: string
  readonly done: boolean
}

const shownItems = (m: Model, cl: Checklist): Array<ShownItem> => {
  const items: Array<ShownItem> = cl.items.map((item) => ({ ...item }))
  for (const op of m.ops) {
    if (op._tag === "Toggle" && op.cardId === cl.cardId) {
      const i = items.findIndex((item) => item.id === op.itemId)
      if (i >= 0) items[i] = { ...items[i]!, done: op.done }
    } else if (op._tag === "AddItem" && op.cardId === cl.cardId) {
      items.push({ id: null, text: op.text, done: false })
    }
  }
  return items
}

const findShown = (shown: Shown, id: number): { column: Column; index: number; card: ShownCard } | undefined => {
  for (const column of COLUMNS) {
    const index = shown[column].findIndex((card) => card.id === id)
    if (index >= 0) return { column, index, card: shown[column][index]! }
  }
  return undefined
}

const findBase = (cols: Cols, id: number): Column | undefined =>
  COLUMNS.find((c) => cols[c].cards.some((card) => card.id === id))

const WIP_LIMIT = 3

// ---------------------------------------------------------------------------
// Steps

interface Result {
  readonly model: Model
  readonly cmds: ReadonlyArray<Cmd>
}

const setCol = (cols: Cols, column: Column, f: (col: ColState) => ColState): Cols => ({ ...cols, [column]: f(cols[column]) })

const editBaseCard = (cols: Cols, id: number, f: (card: Card) => Card): Cols => {
  const column = findBase(cols, id)
  if (!column) return cols
  return setCol(cols, column, (col) => ({ ...col, cards: col.cards.map((card) => (card.id === id ? f(card) : card)) }))
}

/** Marks columns as touched by a write: refetch them once no write is out. */
const touch = (cols: Cols, columns: ReadonlyArray<Column | undefined>, accepted: boolean): Cols => {
  let out = cols
  for (const c of new Set(columns)) {
    if (c === undefined) continue
    out = setCol(out, c, (col) => ({ ...col, dirty: true, gen: accepted ? col.gen + 1 : col.gen }))
  }
  return out
}

const touchChecklist = (m: Model, cardId: number, accepted: boolean): Model =>
  m.checklist !== null && m.checklist.cardId === cardId
    ? { ...m, checklist: { ...m.checklist, dirty: true, gen: accepted ? m.checklist.gen + 1 : m.checklist.gen } }
    : m

/** Once no write is out, asks again what the writes touched, so the board shows what others did too. */
const flush = (m: Model): Result => {
  if (m.ops.length > 0) return { model: m, cmds: [] }
  let cols = m.cols
  let seq = m.nextId
  const cmds: Array<Cmd> = []
  for (const c of COLUMNS) {
    const col = cols[c]
    if (!col.dirty) continue
    if (col.status !== "ready") {
      cols = setCol(cols, c, (x) => ({ ...x, dirty: false }))
      continue
    }
    const s = seq++
    cols = setCol(cols, c, (x) => ({ ...x, dirty: false, seq: s }))
    cmds.push(FetchCards.make({ column: c, seq: s, gen: col.gen }))
  }
  let checklist = m.checklist
  if (checklist !== null && checklist.dirty) {
    if (checklist.status === "ready" && checklist.cardId === m.selected) {
      const s = seq++
      cmds.push(FetchChecklist.make({ cardId: checklist.cardId, seq: s, gen: checklist.gen }))
      checklist = { ...checklist, dirty: false, seq: s }
    } else {
      checklist = { ...checklist, dirty: false }
    }
  }
  return { model: { ...m, cols, checklist, nextId: seq }, cmds }
}

const withOps = (m: Model, f: (op: Op) => boolean): Model => ({ ...m, ops: m.ops.filter((op) => !f(op)) })

/** Drops the item's toggle record once no toggle of it is out. */
const pruneItemBase = (m: Model): Model => ({
  ...m,
  itemBase: m.itemBase.filter((b) =>
    m.ops.some((op) => op._tag === "Toggle" && op.cardId === b.cardId && op.itemId === b.itemId)
  )
})

const countsOf = (items: ReadonlyArray<Item>) => ({
  done: items.filter((item) => item.done).length,
  total: items.length
})

const freshColumn = (seq: number): ColState => ({ status: "loading", error: "", cards: [], seq, gen: 0, dirty: false })

const initial = (): Result => ({
  model: {
    cols: { todo: freshColumn(1), doing: freshColumn(2), done: freshColumn(3) },
    ops: [],
    itemBase: [],
    nextId: 4,
    newCard: "",
    moveError: null,
    addError: null,
    archiveError: null,
    selected: null,
    titleInput: "",
    itemInput: "",
    renameError: null,
    itemError: null,
    checklist: null
  },
  cmds: [
    FetchCards.make({ column: "todo", seq: 1, gen: 0 }),
    FetchCards.make({ column: "doing", seq: 2, gen: 0 }),
    FetchCards.make({ column: "done", seq: 3, gen: 0 })
  ]
})

const none = (model: Model): Result => ({ model, cmds: [] })

const takeOp = <T extends Op["_tag"]>(m: Model, opId: number, tag: T): (Op & { _tag: T }) | undefined =>
  m.ops.find((op): op is Op & { _tag: T } => op.opId === opId && op._tag === tag)

const handlers = {
  ClickedRetry: (m: Model, { column }: { column: Column }): Result => {
    if (m.cols[column].status !== "error") return none(m)
    const seq = m.nextId
    return {
      model: { ...m, nextId: seq + 1, cols: setCol(m.cols, column, (col) => ({ ...freshColumn(seq), gen: col.gen })) },
      cmds: [FetchCards.make({ column, seq, gen: m.cols[column].gen })]
    }
  },

  SucceededFetchCards: (m: Model, { column, seq, gen, cards }: { column: Column; seq: number; gen: number; cards: ReadonlyArray<Card> }): Result => {
    const col = m.cols[column]
    if (seq !== col.seq) return none(m)
    if (col.status === "ready" && gen !== col.gen) {
      // a write was accepted while this was asked: the answer may predate it
      return flush({ ...m, cols: setCol(m.cols, column, (x) => ({ ...x, dirty: true })) })
    }
    return none({ ...m, cols: setCol(m.cols, column, (x) => ({ ...x, status: "ready", error: "", cards })) })
  },

  FailedFetchCards: (m: Model, { column, seq, reason }: { column: Column; seq: number; reason: string }): Result => {
    const col = m.cols[column]
    // a refresh that fails keeps the cards on screen
    if (seq !== col.seq || col.status === "ready") return none(m)
    return none({ ...m, cols: setCol(m.cols, column, (x) => ({ ...x, status: "error", error: reason })) })
  },

  ClickedMove: (m: Model, { id, direction }: { id: number; direction: "left" | "right" | "up" | "down" }): Result => {
    const shown = shownColumns(m)
    const at = findShown(shown, id)
    if (!at) return none(m)
    const ci = COLUMNS.indexOf(at.column)
    let to: Column = at.column
    let index: number
    switch (direction) {
      case "left":
      case "right": {
        const next = COLUMNS[ci + (direction === "left" ? -1 : 1)]
        if (next === undefined || m.cols[next].status !== "ready") return none(m)
        if (next === "doing" && shown.doing.length >= WIP_LIMIT) return none(m)
        to = next
        index = shown[next].length
        break
      }
      case "up":
        if (at.index === 0) return none(m)
        index = at.index - 1
        break
      case "down":
        if (at.index >= shown[at.column].length - 1) return none(m)
        index = at.index + 1
        break
    }
    const opId = m.nextId
    return {
      model: {
        ...m,
        nextId: opId + 1,
        moveError: null,
        ops: [...m.ops, Op.Move({ opId, cardId: id, to, index, from: at.column })]
      },
      cmds: [MoveCard.make({ opId, id, column: to, index })]
    }
  },

  SucceededMoveCard: (m: Model, { opId, column, index }: { opId: number; column: string; index: number }): Result => {
    const op = takeOp(m, opId, "Move")
    if (!op) return none(m)
    const to: Column = isColumn(column) ? column : op.to
    const from = findBase(m.cols, op.cardId)
    let cols = m.cols
    if (from !== undefined && cols[to].status === "ready") {
      const card = cols[from].cards.find((c) => c.id === op.cardId)!
      cols = setCol(cols, from, (col) => ({ ...col, cards: col.cards.filter((c) => c.id !== op.cardId) }))
      cols = setCol(cols, to, (col) => {
        const cards = [...col.cards]
        cards.splice(Math.max(0, Math.min(index, cards.length)), 0, card)
        return { ...col, cards }
      })
    }
    cols = touch(cols, [from, op.from, op.to, to], true)
    return flush({ ...withOps(m, (o) => o.opId === opId), cols })
  },

  FailedMoveCard: (m: Model, { opId, reason }: { opId: number; reason: string }): Result => {
    const op = takeOp(m, opId, "Move")
    if (!op) return none(m)
    const cols = touch(m.cols, [findBase(m.cols, op.cardId), op.from, op.to], false)
    return flush({ ...withOps(m, (o) => o.opId === opId), cols, moveError: `move error: ${reason}` })
  },

  UpdatedNewCard: (m: Model, { value }: { value: string }): Result => none({ ...m, newCard: value }),

  ClickedAddCard: (m: Model): Result => {
    const title = m.newCard.trim()
    if (title === "" || m.cols.todo.status !== "ready") return none(m)
    const opId = m.nextId
    return {
      model: { ...m, nextId: opId + 1, newCard: "", addError: null, ops: [...m.ops, Op.Add({ opId, title })] },
      cmds: [AddCard.make({ opId, title })]
    }
  },

  SucceededAddCard: (m: Model, { opId, id, title }: { opId: number; id: number; title: string }): Result => {
    const op = takeOp(m, opId, "Add")
    if (!op) return none(m)
    let cols = m.cols
    if (findBase(cols, id) === undefined) {
      cols = setCol(cols, "todo", (col) => ({ ...col, cards: [...col.cards, { id, title, done: 0, total: 0 }] }))
    }
    cols = touch(cols, ["todo"], true)
    return flush({ ...withOps(m, (o) => o.opId === opId), cols })
  },

  FailedAddCard: (m: Model, { opId, reason }: { opId: number; reason: string }): Result => {
    if (!takeOp(m, opId, "Add")) return none(m)
    return flush({
      ...withOps(m, (o) => o.opId === opId),
      cols: touch(m.cols, ["todo"], false),
      addError: `add error: ${reason}`
    })
  },

  ClickedCard: (m: Model, { id }: { id: number }): Result => {
    if (m.selected === id) return none(m)
    if (!findShown(shownColumns(m), id)) return none(m)
    const seq = m.nextId
    return {
      model: {
        ...m,
        nextId: seq + 1,
        selected: id,
        titleInput: "",
        itemInput: "",
        renameError: null,
        itemError: null,
        checklist: { cardId: id, status: "loading", error: "", items: [], seq, gen: 0, dirty: false }
      },
      cmds: [FetchChecklist.make({ cardId: id, seq, gen: 0 })]
    }
  },

  UpdatedTitleInput: (m: Model, { value }: { value: string }): Result => none({ ...m, titleInput: value }),

  ClickedRename: (m: Model): Result => {
    const title = m.titleInput.trim()
    const id = m.selected
    if (title === "" || id === null || !findShown(shownColumns(m), id)) return none(m)
    const opId = m.nextId
    return {
      model: {
        ...m,
        nextId: opId + 1,
        titleInput: "",
        renameError: null,
        ops: [...m.ops, Op.Rename({ opId, cardId: id, title })]
      },
      cmds: [RenameCard.make({ opId, id, title })]
    }
  },

  SucceededRenameCard: (m: Model, { opId, title }: { opId: number; title: string }): Result => {
    const op = takeOp(m, opId, "Rename")
    if (!op) return none(m)
    let cols = editBaseCard(m.cols, op.cardId, (card) => ({ ...card, title }))
    cols = touch(cols, [findBase(cols, op.cardId)], true)
    return flush({ ...withOps(m, (o) => o.opId === opId), cols })
  },

  FailedRenameCard: (m: Model, { opId, reason }: { opId: number; reason: string }): Result => {
    const op = takeOp(m, opId, "Rename")
    if (!op) return none(m)
    return flush({
      ...withOps(m, (o) => o.opId === opId),
      cols: touch(m.cols, [findBase(m.cols, op.cardId)], false),
      renameError: m.selected === op.cardId ? `rename error: ${reason}` : m.renameError
    })
  },

  ClickedArchive: (m: Model): Result => {
    const id = m.selected
    if (id === null || !findShown(shownColumns(m), id)) return none(m)
    const opId = m.nextId
    return {
      model: {
        ...m,
        nextId: opId + 1,
        selected: null,
        checklist: null,
        titleInput: "",
        itemInput: "",
        renameError: null,
        itemError: null,
        archiveError: null,
        ops: [...m.ops, Op.Archive({ opId, cardId: id })]
      },
      cmds: [ArchiveCard.make({ opId, id })]
    }
  },

  SucceededArchiveCard: (m: Model, { opId }: { opId: number }): Result => {
    const op = takeOp(m, opId, "Archive")
    if (!op) return none(m)
    const from = findBase(m.cols, op.cardId)
    let cols = from === undefined
      ? m.cols
      : setCol(m.cols, from, (col) => ({ ...col, cards: col.cards.filter((c) => c.id !== op.cardId) }))
    cols = touch(cols, [from], true)
    return flush({ ...withOps(m, (o) => o.opId === opId), cols })
  },

  FailedArchiveCard: (m: Model, { opId, reason }: { opId: number; reason: string }): Result => {
    const op = takeOp(m, opId, "Archive")
    if (!op) return none(m)
    return flush({
      ...withOps(m, (o) => o.opId === opId),
      cols: touch(m.cols, [findBase(m.cols, op.cardId)], false),
      archiveError: `archive error: ${reason}`
    })
  },

  SucceededFetchChecklist: (m: Model, { cardId, seq, gen, items }: { cardId: number; seq: number; gen: number; items: ReadonlyArray<Item> }): Result => {
    const cl = m.checklist
    if (cl === null || cl.seq !== seq || cl.cardId !== cardId) return none(m)
    if (cl.status === "ready" && gen !== cl.gen) {
      return flush({ ...m, checklist: { ...cl, dirty: true } })
    }
    let cols = m.cols
    // the card's counts follow its checklist, unless writes to it are still out
    const busy = m.ops.some((op) => (op._tag === "Toggle" || op._tag === "AddItem") && op.cardId === cardId)
    if (!busy) cols = editBaseCard(cols, cardId, (card) => ({ ...card, ...countsOf(items) }))
    return none({ ...m, cols, checklist: { ...cl, status: "ready", error: "", items } })
  },

  FailedFetchChecklist: (m: Model, { cardId, seq, reason }: { cardId: number; seq: number; reason: string }): Result => {
    const cl = m.checklist
    if (cl === null || cl.seq !== seq || cl.cardId !== cardId || cl.status === "ready") return none(m)
    return none({ ...m, checklist: { ...cl, status: "error", error: reason } })
  },

  ClickedToggle: (m: Model, { itemId }: { itemId: number }): Result => {
    const cl = m.checklist
    if (cl === null || cl.status !== "ready" || cl.cardId !== m.selected) return none(m)
    const item = shownItems(m, cl).find((i) => i.id === itemId)
    if (!item) return none(m)
    const cardId = cl.cardId
    const done = !item.done
    const hasBase = m.itemBase.some((b) => b.cardId === cardId && b.itemId === itemId)
    const opId = m.nextId
    return {
      model: {
        ...m,
        nextId: opId + 1,
        itemError: null,
        itemBase: hasBase ? m.itemBase : [...m.itemBase, { cardId, itemId, done: item.done }],
        ops: [...m.ops, Op.Toggle({ opId, cardId, itemId, done })]
      },
      cmds: [ToggleItem.make({ opId, cardId, itemId, done })]
    }
  },

  SucceededToggleItem: (m: Model, { opId, done }: { opId: number; done: boolean }): Result => {
    const op = takeOp(m, opId, "Toggle")
    if (!op) return none(m)
    const base = m.itemBase.find((b) => b.cardId === op.cardId && b.itemId === op.itemId)
    const was = base ? base.done : !done
    let cols = m.cols
    if (was !== done) {
      cols = editBaseCard(cols, op.cardId, (card) => ({
        ...card,
        done: Math.max(0, Math.min(card.total, card.done + (done ? 1 : -1)))
      }))
    }
    cols = touch(cols, [findBase(cols, op.cardId)], true)
    let next: Model = {
      ...withOps(m, (o) => o.opId === opId),
      cols,
      itemBase: m.itemBase.map((b) => (b === base ? { ...b, done } : b))
    }
    if (next.checklist !== null && next.checklist.cardId === op.cardId) {
      next = {
        ...next,
        checklist: {
          ...next.checklist,
          items: next.checklist.items.map((item) => (item.id === op.itemId ? { ...item, done } : item))
        }
      }
    }
    next = touchChecklist(pruneItemBase(next), op.cardId, true)
    return flush(next)
  },

  FailedToggleItem: (m: Model, { opId, reason }: { opId: number; reason: string }): Result => {
    const op = takeOp(m, opId, "Toggle")
    if (!op) return none(m)
    let next: Model = {
      ...withOps(m, (o) => o.opId === opId),
      cols: touch(m.cols, [findBase(m.cols, op.cardId)], false),
      itemError: m.selected === op.cardId ? `item error: ${reason}` : m.itemError
    }
    next = touchChecklist(pruneItemBase(next), op.cardId, false)
    return flush(next)
  },

  UpdatedItemInput: (m: Model, { value }: { value: string }): Result => none({ ...m, itemInput: value }),

  ClickedAddItem: (m: Model): Result => {
    const text = m.itemInput.trim()
    const cl = m.checklist
    if (text === "" || cl === null || cl.status !== "ready" || cl.cardId !== m.selected) return none(m)
    const opId = m.nextId
    const cardId = cl.cardId
    return {
      model: {
        ...m,
        nextId: opId + 1,
        itemInput: "",
        itemError: null,
        ops: [...m.ops, Op.AddItem({ opId, cardId, text })]
      },
      cmds: [AddItem.make({ opId, cardId, text })]
    }
  },

  SucceededAddItem: (m: Model, { opId, item }: { opId: number; item: Item }): Result => {
    const op = takeOp(m, opId, "AddItem")
    if (!op) return none(m)
    let cols = editBaseCard(m.cols, op.cardId, (card) => ({
      ...card,
      total: card.total + 1,
      done: card.done + (item.done ? 1 : 0)
    }))
    cols = touch(cols, [findBase(cols, op.cardId)], true)
    let next: Model = { ...withOps(m, (o) => o.opId === opId), cols }
    const cl = next.checklist
    if (cl !== null && cl.cardId === op.cardId && !cl.items.some((i) => i.id === item.id)) {
      next = { ...next, checklist: { ...cl, items: [...cl.items, item] } }
    }
    return flush(touchChecklist(next, op.cardId, true))
  },

  FailedAddItem: (m: Model, { opId, reason }: { opId: number; reason: string }): Result => {
    const op = takeOp(m, opId, "AddItem")
    if (!op) return none(m)
    const next: Model = {
      ...withOps(m, (o) => o.opId === opId),
      cols: touch(m.cols, [findBase(m.cols, op.cardId)], false),
      itemError: m.selected === op.cardId ? `item error: ${reason}` : m.itemError
    }
    return flush(touchChecklist(next, op.cardId, false))
  }
}

// ---------------------------------------------------------------------------
// The component

type Dollar = {
  set(model: Model): any
}

const apply = ($: Dollar, r: Result) => {
  let step = $.set(r.model)
  for (const c of r.cmds) step = step.run(c)
  return step
}

const headText = (m: Model, shown: Shown, c: Column) =>
  m.cols[c].status === "ready" ? `${COLUMN_NAMES[c]} (${shown[c].length})` : COLUMN_NAMES[c]

export const BoardPage = Html.component({
  name: "BoardPage",
  model: BoardPageModel,
  message: BoardPageMessage
}).make({
  init: ($) => apply($, initial()),
  update: {
    ClickedRetry: ($, p) => apply($, handlers.ClickedRetry($.model, p)),
    ClickedMove: ($, p) => apply($, handlers.ClickedMove($.model, p)),
    UpdatedNewCard: ($, p) => apply($, handlers.UpdatedNewCard($.model, p)),
    ClickedAddCard: ($) => apply($, handlers.ClickedAddCard($.model)),
    ClickedCard: ($, p) => apply($, handlers.ClickedCard($.model, p)),
    UpdatedTitleInput: ($, p) => apply($, handlers.UpdatedTitleInput($.model, p)),
    ClickedRename: ($) => apply($, handlers.ClickedRename($.model)),
    ClickedArchive: ($) => apply($, handlers.ClickedArchive($.model)),
    ClickedToggle: ($, p) => apply($, handlers.ClickedToggle($.model, p)),
    UpdatedItemInput: ($, p) => apply($, handlers.UpdatedItemInput($.model, p)),
    ClickedAddItem: ($) => apply($, handlers.ClickedAddItem($.model)),
    SucceededFetchCards: ($, p) => apply($, handlers.SucceededFetchCards($.model, p)),
    FailedFetchCards: ($, p) => apply($, handlers.FailedFetchCards($.model, p)),
    SucceededMoveCard: ($, p) => apply($, handlers.SucceededMoveCard($.model, p)),
    FailedMoveCard: ($, p) => apply($, handlers.FailedMoveCard($.model, p)),
    SucceededAddCard: ($, p) => apply($, handlers.SucceededAddCard($.model, p)),
    FailedAddCard: ($, p) => apply($, handlers.FailedAddCard($.model, p)),
    SucceededRenameCard: ($, p) => apply($, handlers.SucceededRenameCard($.model, p)),
    FailedRenameCard: ($, p) => apply($, handlers.FailedRenameCard($.model, p)),
    SucceededArchiveCard: ($, p) => apply($, handlers.SucceededArchiveCard($.model, p)),
    FailedArchiveCard: ($, p) => apply($, handlers.FailedArchiveCard($.model, p)),
    SucceededFetchChecklist: ($, p) => apply($, handlers.SucceededFetchChecklist($.model, p)),
    FailedFetchChecklist: ($, p) => apply($, handlers.FailedFetchChecklist($.model, p)),
    SucceededToggleItem: ($, p) => apply($, handlers.SucceededToggleItem($.model, p)),
    FailedToggleItem: ($, p) => apply($, handlers.FailedToggleItem($.model, p)),
    SucceededAddItem: ($, p) => apply($, handlers.SucceededAddItem($.model, p)),
    FailedAddItem: ($, p) => apply($, handlers.FailedAddItem($.model, p))
  },
  view: (h, m) => {
    const shown = shownColumns(m)
    const wipFull = shown.doing.length >= WIP_LIMIT
    const selected = m.selected === null ? undefined : findShown(shown, m.selected)

    const moveButton = (id: number, direction: "left" | "right" | "up" | "down", disabled: boolean) =>
      h.button.attr("type", "button").attr("data-testid", direction).attr("aria-label", `move ${direction}`)
        .disabled(disabled)
        .on("click", M.ClickedMove({ id, direction }))
        .children(direction)

    const cardRow = (column: Column, card: ShownCard, index: number, count: number) => {
      if (card.id === null) {
        return h.li.key(`pending-${card.opId}`).class("card-row", "pending").children(
          h.span.attr("data-testid", "card").class("card").children(`${card.title} (adding…)`)
        )
      }
      const id = card.id
      const ci = COLUMNS.indexOf(column)
      const left = COLUMNS[ci - 1]
      const right = COLUMNS[ci + 1]
      const blocked = (target: Column) =>
        m.cols[target].status !== "ready" || (target === "doing" && wipFull)
      return h.li.key(`card-${id}`).class("card-row", m.selected === id ? "selected" : "").children(
        h.span.attr("data-testid", "card").class("card").attr("role", "button").attr("tabindex", "0")
          .on("click", M.ClickedCard({ id }))
          .children(`#${id} ${card.title} · ${card.done}/${card.total}`),
        h.span.class("moves").children(
          left !== undefined ? moveButton(id, "left", blocked(left)) : null,
          right !== undefined ? moveButton(id, "right", blocked(right)) : null,
          index > 0 ? moveButton(id, "up", false) : null,
          index < count - 1 ? moveButton(id, "down", false) : null
        )
      )
    }

    const columnView = (c: Column) => {
      const col = m.cols[c]
      const cards = shown[c]
      return h.section.key(c).class("column").attr("data-testid", `col-${c}`).children(
        h.h2.attr("data-testid", `head-${c}`).children(headText(m, shown, c)),
        col.status === "loading"
          ? h.p.class("status").children("loading")
          : col.status === "error"
          ? h.div.class("status").children(
            h.p.attr("role", "alert").children(`error: ${col.error}`),
            h.button.attr("type", "button").attr("data-testid", `retry-${c}`)
              .on("click", M.ClickedRetry({ column: c }))
              .children("retry")
          )
          : h.ul.class("cards").children(cards.map((card, i) => cardRow(c, card, i, cards.length))),
        c === "todo"
          ? h.form.class("add-card").on("submit", M.ClickedAddCard()).children(
            h.input.attr("data-testid", "new-card").attr("placeholder", "New card title")
              .attr("aria-label", "New card title")
              .value(m.newCard)
              .on("input", ({ value }) => M.UpdatedNewCard({ value })),
            h.button.attr("type", "submit").attr("data-testid", "add-card").children("add")
          )
          : null
      )
    }

    const checklistView = () => {
      const cl = m.checklist
      if (cl === null) return h.div.attr("data-testid", "checklist").children("loading checklist")
      if (cl.status === "loading") return h.div.attr("data-testid", "checklist").children("loading checklist")
      if (cl.status === "error") {
        return h.div.attr("data-testid", "checklist").children(h.p.attr("role", "alert").children(`checklist error: ${cl.error}`))
      }
      const items = shownItems(m, cl)
      const done = items.filter((i) => i.done).length
      return h.div.attr("data-testid", "checklist").children(
        h.ul.children(items.map((item, i) =>
          item.id === null
            ? h.li.key(`pending-${i}`).children(
              h.span.attr("data-testid", "item").children(`[ ] ${item.text} (adding…)`)
            )
            : h.li.key(`item-${item.id}`).children(
              h.span.attr("data-testid", "item").children(`${item.done ? "[x]" : "[ ]"} ${item.text}`),
              " ",
              h.button.attr("type", "button").attr("data-testid", "toggle")
                .on("click", M.ClickedToggle({ itemId: item.id }))
                .children("toggle")
            )
        )),
        h.p.attr("data-testid", "progress").children(`${done}/${items.length} done`)
      )
    }

    const detailView = () => {
      if (selected === undefined || selected.card.id === null) {
        return h.aside.class("detail").attr("data-testid", "detail").children(h.p("select a card"))
      }
      const card = selected.card
      return h.aside.class("detail").attr("data-testid", "detail").children(
        h.h2(`#${card.id} ${card.title}`),
        h.p(`in ${COLUMN_NAMES[selected.column]}`),
        h.form.class("rename").on("submit", M.ClickedRename()).children(
          h.input.attr("data-testid", "title-input").attr("aria-label", "New title").attr("placeholder", "New title")
            .value(m.titleInput)
            .on("input", ({ value }) => M.UpdatedTitleInput({ value })),
          h.button.attr("type", "submit").attr("data-testid", "rename").children("rename")
        ),
        m.renameError !== null ? h.p.attr("role", "alert").children(m.renameError) : null,
        h.button.attr("type", "button").attr("data-testid", "archive").on("click", M.ClickedArchive()).children("archive"),
        h.h3("Checklist"),
        checklistView(),
        h.form.class("add-item").on("submit", M.ClickedAddItem()).children(
          h.input.attr("data-testid", "item-input").attr("aria-label", "New item").attr("placeholder", "New item")
            .value(m.itemInput)
            .on("input", ({ value }) => M.UpdatedItemInput({ value })),
          h.button.attr("type", "submit").attr("data-testid", "add-item").children("add item")
        ),
        m.itemError !== null ? h.p.attr("role", "alert").children(m.itemError) : null
      )
    }

    return h.div.class("board-page").children(
      h.div.class("errors").children(
        m.moveError !== null ? h.p.attr("role", "alert").attr("data-testid", "move-error").children(m.moveError) : null,
        m.addError !== null ? h.p.attr("role", "alert").attr("data-testid", "add-error").children(m.addError) : null,
        m.archiveError !== null
          ? h.p.attr("role", "alert").attr("data-testid", "archive-error").children(m.archiveError)
          : null
      ),
      h.div.class("board").children(COLUMNS.map(columnView)),
      detailView()
    )
  }
}).pipe(
  Component.provide(
    Layer.mergeAll(
      FetchCards.layer,
      MoveCard.layer,
      AddCard.layer,
      RenameCard.layer,
      ArchiveCard.layer,
      FetchChecklist.layer,
      ToggleItem.layer,
      AddItem.layer
    ).pipe(Layer.provide(BoardApi.layer))
  )
)

