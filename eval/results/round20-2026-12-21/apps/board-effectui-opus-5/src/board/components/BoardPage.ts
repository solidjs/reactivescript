import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  boardOf,
  Card,
  checklistOf,
  Column,
  columnName,
  columns,
  findCard,
  foldIntoBoard,
  foldIntoChecklist,
  Item,
  type Lists,
  Op,
  type ShownCard
} from "../../domain/Board.ts"
import { Api } from "../services/Api.ts"

/** Doing holds at most this many cards. */
const doingLimit = 3

const Direction = Schema.Literals(["left", "right", "up", "down"])
type Direction = typeof Direction.Type

export const BoardMessage = UiSchema.TaggedEnum({
  LoadedColumn: { column: Column, req: Schema.Number, cards: Schema.Array(Card) },
  FailedLoadColumn: { column: Column, req: Schema.Number, message: Schema.String },
  ClickedRetryColumn: { column: Column },
  ClickedMove: { cardId: Schema.Number, direction: Direction },
  UpdatedNewCard: { text: Schema.String },
  SubmittedNewCard: {},
  ClickedCard: { cardId: Schema.Number },
  UpdatedTitleInput: { text: Schema.String },
  SubmittedRename: {},
  ClickedArchive: {},
  LoadedChecklist: { cardId: Schema.Number, req: Schema.Number, items: Schema.Array(Item) },
  FailedLoadChecklist: { cardId: Schema.Number, req: Schema.Number, message: Schema.String },
  ClickedRetryChecklist: {},
  ClickedToggle: { itemId: Schema.Number },
  UpdatedItemInput: { text: Schema.String },
  SubmittedNewItem: {},
  SucceededWrite: { opId: Schema.Number, newId: Schema.NullOr(Schema.Number) },
  FailedWrite: { opId: Schema.Number, message: Schema.String }
})
type BoardMessage = typeof BoardMessage.Type

// ---------------------------------------------------------------------------
// Commands. Each one reports back with this page's messages, its failure
// included, so `update` sees every answer.

const written = (opId: number) => <A>(effect: Effect.Effect<A, string>, newId: (a: A) => number | null = () => null) =>
  effect.pipe(Effect.match({
    onSuccess: (a) => BoardMessage.SucceededWrite({ opId, newId: newId(a) }),
    onFailure: (message) => BoardMessage.FailedWrite({ opId, message })
  }))

class LoadColumn extends Command.Service<LoadColumn>()("board/LoadColumn", {
  args: { column: Column, req: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ column, req }) =>
      api.fetchCards(column).pipe(Effect.match({
        onSuccess: (cards) => BoardMessage.LoadedColumn({ column, req, cards }),
        onFailure: (message) => BoardMessage.FailedLoadColumn({ column, req, message })
      }))
  }))
}

class MoveCard extends Command.Service<MoveCard>()("board/MoveCard", {
  args: { opId: Schema.Number, cardId: Schema.Number, column: Column, index: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ cardId, column, index, opId }) => written(opId)(api.moveCard(cardId, column, index))
  }))
}

class AddCard extends Command.Service<AddCard>()("board/AddCard", {
  args: { opId: Schema.Number, title: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ opId, title }) => written(opId)(api.addCard("todo", title), (card) => card.id)
  }))
}

class RenameCard extends Command.Service<RenameCard>()("board/RenameCard", {
  args: { opId: Schema.Number, cardId: Schema.Number, title: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ cardId, opId, title }) => written(opId)(api.renameCard(cardId, title))
  }))
}

class ArchiveCard extends Command.Service<ArchiveCard>()("board/ArchiveCard", {
  args: { opId: Schema.Number, cardId: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ cardId, opId }) => written(opId)(api.archiveCard(cardId))
  }))
}

class LoadChecklist extends Command.Service<LoadChecklist>()("board/LoadChecklist", {
  args: { cardId: Schema.Number, req: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ cardId, req }) =>
      api.fetchChecklist(cardId).pipe(Effect.match({
        onSuccess: (items) => BoardMessage.LoadedChecklist({ cardId, req, items }),
        onFailure: (message) => BoardMessage.FailedLoadChecklist({ cardId, req, message })
      }))
  }))
}

class ToggleItem extends Command.Service<ToggleItem>()("board/ToggleItem", {
  args: { opId: Schema.Number, cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ cardId, done, itemId, opId }) => written(opId)(api.toggleItem(cardId, itemId, done))
  }))
}

class AddItem extends Command.Service<AddItem>()("board/AddItem", {
  args: { opId: Schema.Number, cardId: Schema.Number, text: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ cardId, opId, text }) => written(opId)(api.addItem(cardId, text), (item) => item.id)
  }))
}

type BoardCommand =
  | ReturnType<typeof LoadColumn.make>
  | ReturnType<typeof MoveCard.make>
  | ReturnType<typeof AddCard.make>
  | ReturnType<typeof RenameCard.make>
  | ReturnType<typeof ArchiveCard.make>
  | ReturnType<typeof LoadChecklist.make>
  | ReturnType<typeof ToggleItem.make>
  | ReturnType<typeof AddItem.make>

// ---------------------------------------------------------------------------
// The Model. Each column and the checklist keep what the server last said.
// The writes still out live in `ops`, in the order they were issued, and the
// view lays them over the server's answers. An answer to a load is dropped
// when a write touching it was issued after the load was asked, since it
// can't tell whether the server had that write yet; the page asks again once
// no writes are out.

const ColumnState = Schema.Struct({
  cards: Schema.NullOr(Schema.Array(Card)),
  loading: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
  /** The latest load asked; older answers are ignored. */
  req: Schema.Number,
  /** Bumped by each write that touches the column. */
  epoch: Schema.Number,
  /** `epoch` when the latest load was asked. */
  askEpoch: Schema.Number,
  /** A write touched the column since it last loaded: ask again once no writes are out. */
  dirty: Schema.Boolean
})
type ColumnState = typeof ColumnState.Type

const ChecklistState = Schema.Struct({
  cardId: Schema.Number,
  items: Schema.NullOr(Schema.Array(Item)),
  loading: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
  req: Schema.Number,
  epoch: Schema.Number,
  askEpoch: Schema.Number,
  dirty: Schema.Boolean
})
type ChecklistState = typeof ChecklistState.Type

const CardError = Schema.NullOr(Schema.Struct({ cardId: Schema.Number, message: Schema.String }))

const BoardModel = Schema.Struct({
  cols: Schema.Struct({ todo: ColumnState, doing: ColumnState, done: ColumnState }),
  ops: Schema.Array(Op),
  nextId: Schema.Number,
  selected: Schema.NullOr(Schema.Number),
  checklist: Schema.NullOr(ChecklistState),
  newCard: Schema.String,
  titleInput: Schema.String,
  itemInput: Schema.String,
  moveError: Schema.NullOr(Schema.String),
  addError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String),
  renameError: CardError,
  itemError: CardError
})
type BoardModel = typeof BoardModel.Type

type Next = { readonly model: BoardModel; readonly commands: ReadonlyArray<BoardCommand> }

const loadingColumn = (req: number): ColumnState => ({
  cards: null,
  loading: true,
  error: null,
  req,
  epoch: 0,
  askEpoch: 0,
  dirty: false
})

const baseOf = (model: BoardModel): Record<Column, ReadonlyArray<Card> | null> => ({
  todo: model.cols.todo.cards,
  doing: model.cols.doing.cards,
  done: model.cols.done.cards
})

const boardShown = (model: BoardModel): Lists => boardOf(baseOf(model), model.ops)

const updateColumn = (model: BoardModel, column: Column, f: (col: ColumnState) => ColumnState): BoardModel => ({
  ...model,
  cols: { ...model.cols, [column]: f(model.cols[column]) }
})

/** Records a new write: it shows at once, and loads asked before it no longer count for what it touches. */
const issue = (
  model: BoardModel,
  op: Op,
  touched: ReadonlyArray<Column>,
  touchesChecklist: boolean
): BoardModel => {
  let next: BoardModel = { ...model, ops: [...model.ops, op] }
  for (const column of new Set(touched)) {
    next = updateColumn(next, column, (col) => ({ ...col, epoch: col.epoch + 1, dirty: true }))
  }
  if (touchesChecklist && next.checklist !== null) {
    next = { ...next, checklist: { ...next.checklist, epoch: next.checklist.epoch + 1, dirty: true } }
  }
  return next
}

const askChecklist = (model: BoardModel, cardId: number): Next => {
  const req = model.nextId
  const checklist: ChecklistState = model.checklist !== null && model.checklist.cardId === cardId
    ? { ...model.checklist, loading: true, req, askEpoch: model.checklist.epoch, dirty: false }
    : { cardId, items: null, loading: true, error: null, req, epoch: 0, askEpoch: 0, dirty: false }
  return {
    model: { ...model, nextId: req + 1, checklist },
    commands: [LoadChecklist.make({ cardId, req })]
  }
}

const askColumn = (model: BoardModel, column: Column): Next => {
  const req = model.nextId
  const next = updateColumn({ ...model, nextId: req + 1 }, column, (col) => ({
    ...col,
    loading: true,
    error: col.cards === null ? null : col.error,
    req,
    askEpoch: col.epoch,
    dirty: false
  }))
  return { model: next, commands: [LoadColumn.make({ column, req })] }
}

/** Once no writes are out, asks again for what the writes touched, so other people's changes show too. */
const reaskWhenQuiet = (model: BoardModel): Next => {
  if (model.ops.length > 0) return { model, commands: [] }
  let next = model
  const commands: Array<BoardCommand> = []
  for (const column of columns) {
    if (!next.cols[column].dirty) continue
    const asked = askColumn(next, column)
    next = asked.model
    commands.push(...asked.commands)
  }
  if (next.checklist !== null && next.checklist.dirty) {
    const asked = askChecklist(next, next.checklist.cardId)
    next = asked.model
    commands.push(...asked.commands)
  }
  return { model: next, commands }
}

/** Folds the accepted writes at the head of the list into what the server last said. */
const foldAccepted = (model: BoardModel): BoardModel => {
  let base = baseOf(model)
  let checklist = model.checklist
  let ops = model.ops
  while (ops.length > 0 && ops[0]!.state === "accepted") {
    const op = ops[0]!
    base = foldIntoBoard(base, op)
    if (checklist !== null && checklist.items !== null) {
      checklist = { ...checklist, items: foldIntoChecklist(checklist.cardId, checklist.items, op) }
    }
    ops = ops.slice(1)
  }
  return {
    ...model,
    ops,
    checklist,
    cols: {
      todo: { ...model.cols.todo, cards: base.todo },
      doing: { ...model.cols.doing, cards: base.doing },
      done: { ...model.cols.done, cards: base.done }
    }
  }
}

const settle = (model: BoardModel): Next => reaskWhenQuiet(foldAccepted(model))

const accept = (model: BoardModel, opId: number, newId: number | null): Next => {
  if (!model.ops.some((op) => op.opId === opId)) return { model, commands: [] }
  const ops = model.ops.map((op): Op => {
    if (op.opId !== opId) return op
    switch (op._tag) {
      case "Add":
        return { ...op, state: "accepted", cardId: newId }
      case "AddItem":
        return { ...op, state: "accepted", itemId: newId }
      default:
        return { ...op, state: "accepted" }
    }
  })
  return settle({ ...model, ops })
}

const decline = (model: BoardModel, opId: number, message: string): Next => {
  const index = model.ops.findIndex((op) => op.opId === opId)
  if (index < 0) return { model, commands: [] }
  const op = model.ops[index]!
  let ops = model.ops.filter((_, i) => i !== index)
  // A later toggle of the same item was issued on top of this one: it now
  // starts from where this one started.
  if (op._tag === "Toggle") {
    const later = ops.findIndex((o, i) => i >= index && o._tag === "Toggle" && o.itemId === op.itemId && o.cardId === op.cardId)
    if (later >= 0) {
      ops = ops.map((o, i) => i === later && o._tag === "Toggle" ? { ...o, from: op.from } : o)
    }
  }
  let next: BoardModel = { ...model, ops }
  switch (op._tag) {
    case "Move":
      next = { ...next, moveError: message }
      break
    case "Add":
      next = { ...next, addError: message }
      break
    case "Rename":
      next = { ...next, renameError: { cardId: op.cardId, message } }
      break
    case "Archive":
      next = { ...next, archiveError: message }
      break
    case "Toggle":
    case "AddItem":
      next = { ...next, itemError: { cardId: op.cardId, message } }
      break
  }
  return settle(next)
}

const shownChecklist = (model: BoardModel) =>
  model.checklist === null || model.checklist.items === null
    ? null
    : checklistOf(model.checklist.cardId, model.checklist.items, model.ops)

const neighbour = (column: Column, direction: "left" | "right"): Column | undefined => {
  const i = columns.indexOf(column) + (direction === "left" ? -1 : 1)
  return columns[i]
}

/** Where a move button sends a card, or `undefined` when it has nowhere to go or may not go. */
const moveTarget = (
  lists: Lists,
  column: Column,
  index: number,
  direction: Direction
): { readonly column: Column; readonly index: number } | undefined => {
  const list = lists[column]
  if (list === null) return undefined
  switch (direction) {
    case "up":
      return index > 0 ? { column, index: index - 1 } : undefined
    case "down":
      return index < list.length - 1 ? { column, index: index + 1 } : undefined
    case "left":
    case "right": {
      const to = neighbour(column, direction)
      if (to === undefined) return undefined
      const target = lists[to]
      if (target === null) return undefined
      if (to === "doing" && target.length >= doingLimit) return undefined
      return { column: to, index: target.length }
    }
  }
}

const hasButton = (lists: Lists, column: Column, index: number, direction: Direction): boolean => {
  const length = lists[column]?.length ?? 0
  switch (direction) {
    case "up":
      return index > 0
    case "down":
      return index < length - 1
    case "left":
      return column !== "todo"
    case "right":
      return column !== "done"
  }
}

const nothing = (model: BoardModel): Next => ({ model, commands: [] })

const initial = (): Next => {
  let model: BoardModel = {
    cols: { todo: loadingColumn(0), doing: loadingColumn(1), done: loadingColumn(2) },
    ops: [],
    nextId: 3,
    selected: null,
    checklist: null,
    newCard: "",
    titleInput: "",
    itemInput: "",
    moveError: null,
    addError: null,
    archiveError: null,
    renameError: null,
    itemError: null
  }
  model = { ...model }
  return {
    model,
    commands: [
      LoadColumn.make({ column: "todo", req: 0 }),
      LoadColumn.make({ column: "doing", req: 1 }),
      LoadColumn.make({ column: "done", req: 2 })
    ]
  }
}

const handle = (model: BoardModel, message: BoardMessage): Next =>
  BoardMessage.match(message, {
    LoadedColumn: ({ cards, column, req }): Next => {
      const col = model.cols[column]
      if (col.req !== req) return nothing(model)
      // A write touching the column went out after this was asked: the answer
      // may or may not hold it, so keep what is shown and ask again later.
      if (col.epoch !== col.askEpoch) {
        return nothing(updateColumn(model, column, (c) => ({ ...c, loading: false, dirty: true })))
      }
      return nothing(updateColumn(model, column, (c) => ({ ...c, cards, loading: false, error: null })))
    },
    FailedLoadColumn: ({ column, message, req }): Next => {
      const col = model.cols[column]
      if (col.req !== req) return nothing(model)
      // With cards already on screen, a failed refresh keeps them.
      return nothing(updateColumn(model, column, (c) => ({
        ...c,
        loading: false,
        error: c.cards === null ? message : null
      })))
    },
    ClickedRetryColumn: ({ column }): Next =>
      model.cols[column].loading ? nothing(model) : askColumn(model, column),
    ClickedMove: ({ cardId, direction }): Next => {
      const lists = boardShown(model)
      const found = findCard(lists, cardId)
      if (found === undefined) return nothing(model)
      const target = moveTarget(lists, found.column, found.index, direction)
      if (target === undefined) return nothing(model)
      const opId = model.nextId
      const next = issue(
        { ...model, nextId: opId + 1, moveError: null },
        Op.Move({ opId, state: "pending", cardId, to: target.column, index: target.index }),
        [found.column, target.column],
        false
      )
      return {
        model: next,
        commands: [MoveCard.make({ opId, cardId, column: target.column, index: target.index })]
      }
    },
    UpdatedNewCard: ({ text }): Next => nothing({ ...model, newCard: text }),
    SubmittedNewCard: (): Next => {
      const title = model.newCard.trim()
      if (title === "" || model.cols.todo.cards === null) return nothing(model)
      const opId = model.nextId
      const next = issue(
        { ...model, nextId: opId + 1, newCard: "", addError: null },
        Op.Add({ opId, state: "pending", title, cardId: null }),
        ["todo"],
        false
      )
      return { model: next, commands: [AddCard.make({ opId, title })] }
    },
    ClickedCard: ({ cardId }): Next => {
      if (model.selected === cardId) return nothing(model)
      return askChecklist({
        ...model,
        selected: cardId,
        checklist: null,
        titleInput: "",
        itemInput: "",
        renameError: null,
        itemError: null
      }, cardId)
    },
    UpdatedTitleInput: ({ text }): Next => nothing({ ...model, titleInput: text }),
    SubmittedRename: (): Next => {
      const title = model.titleInput.trim()
      if (model.selected === null || title === "") return nothing(model)
      const found = findCard(boardShown(model), model.selected)
      if (found === undefined) return nothing(model)
      const opId = model.nextId
      const cardId = model.selected
      const next = issue(
        { ...model, nextId: opId + 1, renameError: null },
        Op.Rename({ opId, state: "pending", cardId, title }),
        [found.column],
        false
      )
      return { model: next, commands: [RenameCard.make({ opId, cardId, title })] }
    },
    ClickedArchive: (): Next => {
      if (model.selected === null) return nothing(model)
      const found = findCard(boardShown(model), model.selected)
      if (found === undefined) return nothing(model)
      const opId = model.nextId
      const cardId = model.selected
      const next = issue(
        {
          ...model,
          nextId: opId + 1,
          selected: null,
          checklist: null,
          titleInput: "",
          itemInput: "",
          archiveError: null,
          renameError: null,
          itemError: null
        },
        Op.Archive({ opId, state: "pending", cardId }),
        [found.column],
        false
      )
      return { model: next, commands: [ArchiveCard.make({ opId, cardId })] }
    },
    LoadedChecklist: ({ cardId, items, req }): Next => {
      const checklist = model.checklist
      if (checklist === null || checklist.cardId !== cardId || checklist.req !== req) return nothing(model)
      if (checklist.epoch !== checklist.askEpoch) {
        return nothing({ ...model, checklist: { ...checklist, loading: false, dirty: true } })
      }
      return nothing({ ...model, checklist: { ...checklist, items, loading: false, error: null } })
    },
    FailedLoadChecklist: ({ cardId, message, req }): Next => {
      const checklist = model.checklist
      if (checklist === null || checklist.cardId !== cardId || checklist.req !== req) return nothing(model)
      return nothing({
        ...model,
        checklist: { ...checklist, loading: false, error: checklist.items === null ? message : null }
      })
    },
    ClickedRetryChecklist: (): Next =>
      model.checklist === null || model.checklist.loading
        ? nothing(model)
        : askChecklist(model, model.checklist.cardId),
    ClickedToggle: ({ itemId }): Next => {
      const checklist = model.checklist
      const items = shownChecklist(model)
      if (checklist === null || items === null || model.selected !== checklist.cardId) return nothing(model)
      const item = items.find((i) => i.id === itemId)
      const found = findCard(boardShown(model), checklist.cardId)
      if (item === undefined || found === undefined) return nothing(model)
      const opId = model.nextId
      const cardId = checklist.cardId
      const done = !item.done
      const next = issue(
        { ...model, nextId: opId + 1, itemError: null },
        Op.Toggle({ opId, state: "pending", cardId, itemId, done, from: item.done }),
        [found.column],
        true
      )
      return { model: next, commands: [ToggleItem.make({ opId, cardId, itemId, done })] }
    },
    UpdatedItemInput: ({ text }): Next => nothing({ ...model, itemInput: text }),
    SubmittedNewItem: (): Next => {
      const text = model.itemInput.trim()
      const checklist = model.checklist
      if (text === "" || checklist === null || checklist.items === null) return nothing(model)
      const found = findCard(boardShown(model), checklist.cardId)
      if (found === undefined) return nothing(model)
      const opId = model.nextId
      const cardId = checklist.cardId
      const next = issue(
        { ...model, nextId: opId + 1, itemInput: "", itemError: null },
        Op.AddItem({ opId, state: "pending", cardId, text, itemId: null }),
        [found.column],
        true
      )
      return { model: next, commands: [AddItem.make({ opId, cardId, text })] }
    },
    SucceededWrite: ({ newId, opId }): Next => accept(model, opId, newId),
    FailedWrite: ({ message, opId }): Next => decline(model, opId, message)
  })

// ---------------------------------------------------------------------------

const testid = "data-testid"

export const BoardPageNoDeps = Html.component({
  name: "BoardPage",
  model: BoardModel,
  message: BoardMessage
}).make({
  init: ($) => {
    const { commands, model } = initial()
    return $.set(model).run(...commands)
  },
  update: ($, message) => {
    const { commands, model } = handle($.model, message)
    return commands.length === 0 ? $.set(model) : $.set(model).run(...commands)
  },
  view: (h, model) => {
    const lists = boardShown(model)
    const doingFull = (lists.doing?.length ?? 0) >= doingLimit

    const moveButton = (card: ShownCard, column: Column, index: number, direction: Direction) => {
      if (card.id === null || !hasButton(lists, column, index, direction)) return null
      const label = { left: "←", right: "→", up: "↑", down: "↓" }[direction]
      const name = { left: "Move left", right: "Move right", up: "Move up", down: "Move down" }[direction]
      const disabled = moveTarget(lists, column, index, direction) === undefined ||
        (doingFull && ((column === "todo" && direction === "right") || (column === "done" && direction === "left")))
      return h.button
        .attrs({ [testid]: direction, type: "button", "aria-label": name, title: name })
        .class("move")
        .disabled(disabled)
        .on("click", BoardMessage.ClickedMove({ cardId: card.id, direction }))
        .children(label)
    }

    const cardRow = (card: ShownCard, column: Column, index: number) =>
      h.li.key(card.key).class("card-row", card.id !== null && card.id === model.selected && "selected").children(
        card.id === null
          ? h.span.attrs({ [testid]: "card", "aria-busy": "true" }).class("card", "pending").children(
            `${card.title} (adding…)`
          )
          : h.button
            .attrs({ [testid]: "card", type: "button", "aria-pressed": card.id === model.selected ? "true" : "false" })
            .class("card")
            .on("click", BoardMessage.ClickedCard({ cardId: card.id }))
            .children(`#${card.id} ${card.title} · ${card.done}/${card.total}`),
        h.span.class("moves").children(
          moveButton(card, column, index, "left"),
          moveButton(card, column, index, "up"),
          moveButton(card, column, index, "down"),
          moveButton(card, column, index, "right")
        )
      )

    const columnView = (column: Column) => {
      const state = model.cols[column]
      const cards = lists[column]
      return h.section.key(column).attrs({ [testid]: `col-${column}`, "aria-labelledby": `head-${column}` }).class(
        "column"
      ).children(
        h.h2.attrs({ [testid]: `head-${column}`, id: `head-${column}` }).children(
          cards === null ? columnName[column] : `${columnName[column]} (${cards.length})`
        ),
        cards !== null
          ? h.ul.class("cards").children(cards.map((card, index) => cardRow(card, column, index)))
          : state.error !== null
          ? h.div.attr("role", "alert").children(
            h.p(`error: ${state.error}`),
            h.button
              .attrs({ [testid]: `retry-${column}`, type: "button" })
              .disabled(state.loading)
              .on("click", BoardMessage.ClickedRetryColumn({ column }))
              .children("Retry")
          )
          : h.p.attr("aria-busy", "true").children("loading"),
        column === "todo" && h.form.class("add-card").on("submit", BoardMessage.SubmittedNewCard()).children(
          h.input
            .attrs({ [testid]: "new-card", type: "text", placeholder: "New card title", "aria-label": "New card title" })
            .value(model.newCard)
            .on("input", ({ value }) => BoardMessage.UpdatedNewCard({ text: value })),
          h.button
            .attrs({ [testid]: "add-card", type: "submit" })
            .disabled(cards === null)
            .children("Add card"),
          model.addError !== null &&
            h.p.attrs({ [testid]: "add-error", role: "alert" }).class("error").children(`add error: ${model.addError}`)
        )
      )
    }

    const detail = () => {
      const found = model.selected === null ? undefined : findCard(lists, model.selected)
      if (found === undefined || found.card.id === null) {
        return h.aside.attrs({ [testid]: "detail", "aria-label": "Card detail" }).class("detail").children(
          h.p.class("muted").children("select a card")
        )
      }
      const cardId = found.card.id
      const checklist = model.checklist !== null && model.checklist.cardId === cardId ? model.checklist : null
      const items = checklist === null ? null : shownChecklist(model)
      const renameError = model.renameError !== null && model.renameError.cardId === cardId
        ? model.renameError.message
        : null
      const itemError = model.itemError !== null && model.itemError.cardId === cardId
        ? model.itemError.message
        : null
      const doneCount = items === null ? 0 : items.filter((item) => item.done).length

      return h.aside.attrs({ [testid]: "detail", "aria-label": "Card detail" }).class("detail").children(
        h.h2(`#${cardId} ${found.card.title}`),
        h.p.class("muted").children(`in ${columnName[found.column]}`),
        h.form.class("row").on("submit", BoardMessage.SubmittedRename()).children(
          h.input
            .attrs({ [testid]: "title-input", type: "text", placeholder: "New title", "aria-label": "New title" })
            .value(model.titleInput)
            .on("input", ({ value }) => BoardMessage.UpdatedTitleInput({ text: value })),
          h.button.attrs({ [testid]: "rename", type: "submit" }).children("Rename")
        ),
        renameError !== null && h.p.attr("role", "alert").class("error").children(`rename error: ${renameError}`),
        h.button
          .attrs({ [testid]: "archive", type: "button" })
          .class("danger")
          .on("click", BoardMessage.ClickedArchive())
          .children("Archive"),
        h.section.attrs({ [testid]: "checklist", "aria-label": "Checklist" }).class("checklist").children(
          h.h3("Checklist"),
          items !== null
            ? h.ul.children(items.map((item) =>
              h.li.key(item.key).class("item-row").children(
                h.span.attr(testid, "item").class(item.done && "done").children(
                  `${item.done ? "[x]" : "[ ]"} ${item.text}${item.id === null ? " (adding…)" : ""}`
                ),
                item.id !== null && h.button
                  .attrs({ [testid]: "toggle", type: "button", "aria-pressed": item.done ? "true" : "false" })
                  .on("click", BoardMessage.ClickedToggle({ itemId: item.id }))
                  .children(item.done ? "Undo" : "Done")
              )
            ))
            : checklist !== null && checklist.error !== null
            ? h.div.attr("role", "alert").children(
              h.p(`checklist error: ${checklist.error}`),
              h.button
                .attrs({ [testid]: "retry-checklist", type: "button" })
                .disabled(checklist.loading)
                .on("click", BoardMessage.ClickedRetryChecklist())
                .children("Retry")
            )
            : h.p.attr("aria-busy", "true").children("loading checklist"),
          items !== null && h.p.attr(testid, "progress").children(`${doneCount}/${items.length} done`)
        ),
        itemError !== null && h.p.attr("role", "alert").class("error").children(`item error: ${itemError}`),
        h.form.class("row").on("submit", BoardMessage.SubmittedNewItem()).children(
          h.input
            .attrs({ [testid]: "item-input", type: "text", placeholder: "New item", "aria-label": "New checklist item" })
            .value(model.itemInput)
            .on("input", ({ value }) => BoardMessage.UpdatedItemInput({ text: value })),
          h.button.attrs({ [testid]: "add-item", type: "submit" }).disabled(items === null).children("Add item")
        )
      )
    }

    return h.div.class("board-page").children(
      model.moveError !== null &&
        h.p.attrs({ [testid]: "move-error", role: "alert" }).class("error").children(`move error: ${model.moveError}`),
      model.archiveError !== null &&
        h.p.attrs({ [testid]: "archive-error", role: "alert" }).class("error").children(
          `archive error: ${model.archiveError}`
        ),
      h.div.class("board-layout").children(
        h.div.class("columns").children(columns.map(columnView)),
        detail()
      )
    )
  }
})

export const BoardPage = BoardPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      LoadColumn.layer,
      MoveCard.layer,
      AddCard.layer,
      RenameCard.layer,
      ArchiveCard.layer,
      LoadChecklist.layer,
      ToggleItem.layer,
      AddItem.layer
    ).pipe(Layer.provide(Api.layer))
  )
)
