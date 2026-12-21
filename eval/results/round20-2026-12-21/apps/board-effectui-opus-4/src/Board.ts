import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BoardApi } from "./BoardApi.ts"
import {
  acceptInto,
  BoardModel,
  Card,
  Column,
  columnName,
  columns,
  findCard,
  Item,
  Op,
  shownBoard,
  shownItems
} from "./boardModel.ts"
import type { Accepted, ShownBoard } from "./boardModel.ts"

const Direction = Schema.Literals(["left", "right", "up", "down"])
type Direction = typeof Direction.Type

export const BoardMessage = UiSchema.TaggedEnum({
  ClickedRetry: { column: Column },
  SucceededFetchCards: { column: Column, gen: Schema.Number, cards: Schema.Array(Card) },
  FailedFetchCards: { column: Column, gen: Schema.Number, message: Schema.String },
  ClickedMove: { cardId: Schema.Number, direction: Direction },
  UpdatedNewCard: { value: Schema.String },
  ClickedAddCard: {},
  ClickedCard: { cardId: Schema.Number },
  UpdatedTitleInput: { value: Schema.String },
  ClickedRename: {},
  ClickedArchive: {},
  SucceededFetchChecklist: { cardId: Schema.Number, gen: Schema.Number, items: Schema.Array(Item) },
  FailedFetchChecklist: { cardId: Schema.Number, gen: Schema.Number, message: Schema.String },
  ClickedToggle: { itemId: Schema.Number },
  UpdatedItemInput: { value: Schema.String },
  ClickedAddItem: {},
  SucceededSendWrite: { opId: Schema.Number, id: Schema.NullOr(Schema.Number), text: Schema.NullOr(Schema.String) },
  FailedSendWrite: { opId: Schema.Number, message: Schema.String }
})

export class FetchCards extends Command.Service<FetchCards>()("board/FetchCards", {
  args: { column: Column, gen: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ column, gen }) =>
      api.fetchCards(column).pipe(Effect.match({
        onSuccess: (cards) => BoardMessage.SucceededFetchCards({ column, gen, cards }),
        onFailure: (message) => BoardMessage.FailedFetchCards({ column, gen, message })
      }))
  }))
}

export class FetchChecklist extends Command.Service<FetchChecklist>()("board/FetchChecklist", {
  args: { cardId: Schema.Number, gen: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ cardId, gen }) =>
      api.fetchChecklist(cardId).pipe(Effect.match({
        onSuccess: (items) => BoardMessage.SucceededFetchChecklist({ cardId, gen, items }),
        onFailure: (message) => BoardMessage.FailedFetchChecklist({ cardId, gen, message })
      }))
  }))
}

// Sends one of the board's writes to the server.
export class SendWrite extends Command.Service<SendWrite>()("board/SendWrite", {
  args: { op: Op },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    const send = (op: Op): Effect.Effect<Accepted, string> => {
      switch (op._tag) {
        case "Move":
          return Effect.as(api.moveCard(op.cardId, op.column, op.index), { id: null, text: null })
        case "Add":
          return Effect.map(api.addCard("todo", op.title), (card) => ({ id: card.id, text: card.title }))
        case "Archive":
          return Effect.as(api.archiveCard(op.cardId), { id: null, text: null })
        case "Rename":
          return Effect.map(api.renameCard(op.cardId, op.title), (card) => ({ id: card.id, text: card.title }))
        case "Toggle":
          return Effect.as(api.toggleItem(op.cardId, op.itemId, op.done), { id: null, text: null })
        case "AddItem":
          return Effect.map(api.addItem(op.cardId, op.text), (item) => ({ id: item.id, text: item.text }))
      }
    }
    return ({ op }) =>
      send(op).pipe(Effect.match({
        onSuccess: ({ id, text }) => BoardMessage.SucceededSendWrite({ opId: op.opId, id, text }),
        onFailure: (message) => BoardMessage.FailedSendWrite({ opId: op.opId, message })
      }))
  }))
}

type BoardCommand =
  | ReturnType<typeof FetchCards.make>
  | ReturnType<typeof FetchChecklist.make>
  | ReturnType<typeof SendWrite.make>

const WIP_LIMIT = 3

const loadingCol = { status: "loading" as const, message: "", cards: [], gen: 0 }

const initialModel: BoardModel = {
  cols: { todo: loadingCol, doing: loadingCol, done: loadingCol },
  ops: [],
  nextOpId: 1,
  boardStale: false,
  checklistStale: false,
  selected: null,
  checklist: null,
  checklistGen: 0,
  newCard: "",
  titleInput: "",
  itemInput: "",
  moveError: null,
  addError: null,
  archiveError: null,
  renameError: null,
  itemError: null
}

// Once no write is in flight, ask again for what the writes touched, quietly:
// other people change the board too. Waiting until every write has settled
// keeps an answer from landing between a write and its own result.
const refresh = (model: BoardModel): [BoardModel, Array<BoardCommand>] => {
  if (model.ops.length > 0) return [model, []]
  const commands: Array<BoardCommand> = []
  let next = model
  if (model.boardStale) {
    const cols = { ...model.cols }
    for (const column of columns) {
      const state = cols[column]
      if (state.status !== "loaded") continue
      const gen = state.gen + 1
      cols[column] = { ...state, gen }
      commands.push(FetchCards.make({ column, gen }))
    }
    next = { ...next, cols, boardStale: false }
  }
  if (model.checklistStale) {
    const checklist = next.checklist
    if (checklist !== null && checklist.status === "loaded" && checklist.cardId === next.selected) {
      const gen = next.checklistGen + 1
      next = { ...next, checklistGen: gen, checklist: { ...checklist, gen } }
      commands.push(FetchChecklist.make({ cardId: checklist.cardId, gen }))
    }
    next = { ...next, checklistStale: false }
  }
  return [next, commands]
}

const startWrite = (model: BoardModel, op: Op): [BoardModel, BoardCommand] => [
  { ...model, ops: [...model.ops, op], nextOpId: model.nextOpId + 1 },
  SendWrite.make({ op })
]

const isItemOp = (op: Op) => op._tag === "Toggle" || op._tag === "AddItem"

const doingFull = (board: ShownBoard) => (board.doing?.length ?? 0) >= WIP_LIMIT

// Where a move button sends a card, or null when it has nowhere to go.
const moveTarget = (
  board: ShownBoard,
  column: Column,
  index: number,
  direction: Direction
): { column: Column; index: number } | null => {
  const at = columns.indexOf(column)
  const own = board[column] ?? []
  switch (direction) {
    case "up":
      return index > 0 ? { column, index: index - 1 } : null
    case "down":
      return index < own.length - 1 ? { column, index: index + 1 } : null
    case "left":
    case "right": {
      const other = columns[at + (direction === "left" ? -1 : 1)]
      if (other === undefined) return null
      return { column: other, index: board[other]?.length ?? 0 }
    }
  }
}

// A move that is there but can't be made now: the target column isn't
// loaded, or it would put a fourth card in Doing.
const moveBlocked = (board: ShownBoard, from: Column, to: Column) =>
  board[to] === null || (to === "doing" && from !== "doing" && doingFull(board))

const selectCard = (model: BoardModel, cardId: number): [BoardModel, Array<BoardCommand>] => {
  const gen = model.checklistGen + 1
  return [
    {
      ...model,
      selected: cardId,
      titleInput: "",
      itemInput: "",
      renameError: null,
      itemError: null,
      checklistGen: gen,
      checklist: { cardId, status: "loading", message: "", items: [], gen }
    },
    [FetchChecklist.make({ cardId, gen })]
  ]
}

const H = Html.component({
  name: "Board",
  model: BoardModel,
  message: BoardMessage
})

export const BoardNoDeps = H.make({
  init: ($) =>
    $.set(initialModel).run(...columns.map((column) => FetchCards.make({ column, gen: 0 }))),
  update: {
    ClickedRetry: ($, { column }) => {
      const state = $.model.cols[column]
      if (state.status !== "failed") return $.model
      const gen = state.gen + 1
      return $.evolve({ cols: (cols) => ({ ...cols, [column]: { status: "loading", message: "", cards: [], gen } }) })
        .run(FetchCards.make({ column, gen }))
    },
    SucceededFetchCards: ($, { cards, column, gen }) => {
      const state = $.model.cols[column]
      if (state.gen !== gen) return $.model
      return $.evolve({ cols: (cols) => ({ ...cols, [column]: { status: "loaded", message: "", cards, gen } }) })
    },
    FailedFetchCards: ($, { column, gen, message }) => {
      const state = $.model.cols[column]
      // A quiet refresh that fails keeps what the column shows.
      if (state.gen !== gen || state.status !== "loading") return $.model
      return $.evolve({ cols: (cols) => ({ ...cols, [column]: { status: "failed", message, cards: [], gen } }) })
    },
    ClickedMove: ($, { cardId, direction }) => {
      const board = shownBoard($.model)
      const found = findCard(board, cardId)
      if (found === null) return $.model
      const target = moveTarget(board, found.column, found.index, direction)
      if (target === null || moveBlocked(board, found.column, target.column)) return $.model
      const [next, command] = startWrite(
        { ...$.model, moveError: null },
        { _tag: "Move", opId: $.model.nextOpId, cardId, column: target.column, index: target.index }
      )
      return $.set(next).run(command)
    },
    UpdatedNewCard: ($, { value }) => $.evolve({ newCard: value }),
    ClickedAddCard: ($) => {
      const title = $.model.newCard.trim()
      if (title === "" || $.model.cols.todo.status !== "loaded") return $.model
      const [next, command] = startWrite(
        { ...$.model, newCard: "", addError: null },
        { _tag: "Add", opId: $.model.nextOpId, title }
      )
      return $.set(next).run(command)
    },
    ClickedCard: ($, { cardId }) => {
      if ($.model.selected === cardId) return $.model
      if (findCard(shownBoard($.model), cardId) === null) return $.model
      const [next, commands] = selectCard($.model, cardId)
      return $.set(next).run(...commands)
    },
    UpdatedTitleInput: ($, { value }) => $.evolve({ titleInput: value }),
    ClickedRename: ($) => {
      const cardId = $.model.selected
      const title = $.model.titleInput.trim()
      if (cardId === null || title === "" || findCard(shownBoard($.model), cardId) === null) return $.model
      const [next, command] = startWrite(
        { ...$.model, renameError: null },
        { _tag: "Rename", opId: $.model.nextOpId, cardId, title }
      )
      return $.set(next).run(command)
    },
    ClickedArchive: ($) => {
      const cardId = $.model.selected
      if (cardId === null || findCard(shownBoard($.model), cardId) === null) return $.model
      const [next, command] = startWrite(
        {
          ...$.model,
          archiveError: null,
          selected: null,
          checklist: null,
          titleInput: "",
          itemInput: "",
          renameError: null,
          itemError: null
        },
        { _tag: "Archive", opId: $.model.nextOpId, cardId }
      )
      return $.set(next).run(command)
    },
    SucceededFetchChecklist: ($, { cardId, gen, items }) => {
      const checklist = $.model.checklist
      if (checklist === null || checklist.cardId !== cardId || checklist.gen !== gen) return $.model
      return $.evolve({ checklist: { cardId, status: "loaded", message: "", items, gen } })
    },
    FailedFetchChecklist: ($, { cardId, gen, message }) => {
      const checklist = $.model.checklist
      if (
        checklist === null || checklist.cardId !== cardId || checklist.gen !== gen ||
        checklist.status !== "loading"
      ) return $.model
      return $.evolve({ checklist: { cardId, status: "failed", message, items: [], gen } })
    },
    ClickedToggle: ($, { itemId }) => {
      const cardId = $.model.selected
      const items = shownItems($.model)
      const item = items?.find((i) => i.id === itemId)
      if (cardId === null || item === undefined) return $.model
      const [next, command] = startWrite(
        { ...$.model, itemError: null },
        { _tag: "Toggle", opId: $.model.nextOpId, cardId, itemId, done: !item.done }
      )
      return $.set(next).run(command)
    },
    UpdatedItemInput: ($, { value }) => $.evolve({ itemInput: value }),
    ClickedAddItem: ($) => {
      const cardId = $.model.selected
      const text = $.model.itemInput.trim()
      if (cardId === null || text === "" || shownItems($.model) === null) return $.model
      const [next, command] = startWrite(
        { ...$.model, itemInput: "", itemError: null },
        { _tag: "AddItem", opId: $.model.nextOpId, cardId, text }
      )
      return $.set(next).run(command)
    },
    SucceededSendWrite: ($, { id, opId, text }) => {
      const op = $.model.ops.find((o) => o.opId === opId)
      if (op === undefined) return $.model
      const folded = acceptInto($.model, op, { id, text })
      // Answers asked before this write may not hold it: drop them.
      const cols = { ...folded.cols }
      for (const column of columns) {
        const state = cols[column]
        if (state.status === "loaded") cols[column] = { ...state, gen: state.gen + 1 }
      }
      let checklist = folded.checklist
      let checklistGen = $.model.checklistGen
      if (isItemOp(op) && checklist !== null && checklist.status === "loaded" && checklist.cardId === op.cardId) {
        checklistGen += 1
        checklist = { ...checklist, gen: checklistGen }
      }
      const [next, commands] = refresh({
        ...$.model,
        cols,
        checklist,
        checklistGen,
        ops: $.model.ops.filter((o) => o.opId !== opId),
        boardStale: true,
        checklistStale: $.model.checklistStale || isItemOp(op)
      })
      return $.set(next).run(...commands)
    },
    FailedSendWrite: ($, { message, opId }) => {
      const op = $.model.ops.find((o) => o.opId === opId)
      if (op === undefined) return $.model
      const errors: { -readonly [K in keyof BoardModel]?: BoardModel[K] } = {}
      switch (op._tag) {
        case "Move":
          errors.moveError = `move error: ${message}`
          break
        case "Add":
          errors.addError = `add error: ${message}`
          break
        case "Archive":
          errors.archiveError = `archive error: ${message}`
          break
        case "Rename":
          errors.renameError = { cardId: op.cardId, message: `rename error: ${message}` }
          break
        case "Toggle":
        case "AddItem":
          errors.itemError = { cardId: op.cardId, message: `item error: ${message}` }
          break
      }
      const [next, commands] = refresh({
        ...$.model,
        ...errors,
        ops: $.model.ops.filter((o) => o.opId !== opId),
        boardStale: true,
        checklistStale: $.model.checklistStale || isItemOp(op)
      })
      return $.set(next).run(...commands)
    }
  },
  view: (h, model) => {
    const board = shownBoard(model)
    const full = doingFull(board)
    const selected = model.selected === null ? null : findCard(board, model.selected)
    const items = selected === null ? null : shownItems(model)

    const column = (col: Column) => {
      const state = model.cols[col]
      const cards = board[col]
      const heading = cards === null ? columnName[col] : `${columnName[col]} (${cards.length})`
      return h.section.class("column").attr("style", "flex: 1 1 200px; min-width: 0; background: #f4f5f7; border-radius: 6px; padding: 8px").attr("data-testid", `col-${col}`).children(
        h.h2.attr("data-testid", `head-${col}`).children(heading),
        state.status === "loading" && h.p.class("status").children("loading"),
        state.status === "failed" && h.div.class("status error").children(
          h.span.attr("role", "alert").children(`error: ${state.message}`),
          " ",
          h.button.attr("data-testid", `retry-${col}`).attr("type", "button")
            .on("click", BoardMessage.ClickedRetry({ column: col })).children("retry")
        ),
        cards !== null && h.ul.class("cards").children(
          cards.map((card, index) => {
            const id = card.id
            if (id === null) {
              return h.li.key(card.key).class("card-row pending").children(
                h.span.attr("data-testid", "card").children(`${card.title} (adding…)`)
              )
            }
            const button = (direction: Direction, label: string) => {
              const target = moveTarget(board, col, index, direction)
              if (target === null) return null
              const blocked = moveBlocked(board, col, target.column) ||
                (full && ((col === "todo" && direction === "right") || (col === "done" && direction === "left")))
              return h.button.attr("data-testid", direction).attr("type", "button")
                .attr("aria-label", `${direction} #${id}`)
                .disabled(blocked)
                .on("click", BoardMessage.ClickedMove({ cardId: id, direction }))
                .children(label)
            }
            return h.li.key(card.key).class(model.selected === id ? "card-row selected" : "card-row").children(
              h.span.attr("data-testid", "card").attr("role", "button").attr("tabindex", "0")
                .attr("aria-pressed", model.selected === id ? "true" : "false")
                .on("click", BoardMessage.ClickedCard({ cardId: id }))
                .children(`#${id} ${card.title} · ${card.done}/${card.total}`),
              h.span.class("moves").children(
                button("left", "left"),
                button("right", "right"),
                button("up", "up"),
                button("down", "down")
              )
            )
          })
        ),
        col === "todo" && h.div.class("add-card").children(
          h.input.attr("data-testid", "new-card").attr("type", "text").attr("aria-label", "New card title")
            .value(model.newCard)
            .on("input", ({ value }) => BoardMessage.UpdatedNewCard({ value })),
          h.button.attr("data-testid", "add-card").attr("type", "button")
            .on("click", BoardMessage.ClickedAddCard()).children("add card")
        )
      )
    }

    const detail = () => {
      if (selected === null) return h.p("select a card")
      const id = selected.card.id!
      const checklist = model.checklist
      const done = items?.filter((i) => i.done).length ?? 0
      return h.div.children(
        h.h2(`#${id} ${selected.card.title}`),
        h.p(`in ${columnName[selected.column]}`),
        h.div.class("rename").children(
          h.input.attr("data-testid", "title-input").attr("type", "text").attr("aria-label", "New title")
            .value(model.titleInput)
            .on("input", ({ value }) => BoardMessage.UpdatedTitleInput({ value })),
          h.button.attr("data-testid", "rename").attr("type", "button")
            .on("click", BoardMessage.ClickedRename()).children("rename"),
          h.button.attr("data-testid", "archive").attr("type", "button")
            .on("click", BoardMessage.ClickedArchive()).children("archive")
        ),
        model.renameError !== null && model.renameError.cardId === id &&
          h.p.attr("role", "alert").attr("data-testid", "rename-error").children(model.renameError.message),
        h.section.attr("data-testid", "checklist").children(
          checklist === null || checklist.status === "loading"
            ? h.p("loading checklist")
            : checklist.status === "failed"
            ? h.p.attr("role", "alert").children(`checklist error: ${checklist.message}`)
            : h.div.children(
              h.ul.children((items ?? []).map((item) => {
                const itemId = item.id
                return h.li.key(item.key).class("item-row").children(
                  h.span.attr("data-testid", "item").children(
                    `${item.done ? "[x]" : "[ ]"} ${item.text}${itemId === null ? " (adding…)" : ""}`
                  ),
                  itemId !== null && h.button.attr("data-testid", "toggle").attr("type", "button")
                    .attr("aria-label", `toggle ${item.text}`)
                    .on("click", BoardMessage.ClickedToggle({ itemId })).children("toggle")
                )
              })),
              h.p.attr("data-testid", "progress").children(`${done}/${items?.length ?? 0} done`)
            ),
          h.div.class("add-item").children(
            h.input.attr("data-testid", "item-input").attr("type", "text").attr("aria-label", "New item")
              .value(model.itemInput)
              .on("input", ({ value }) => BoardMessage.UpdatedItemInput({ value })),
            h.button.attr("data-testid", "add-item").attr("type", "button")
              .on("click", BoardMessage.ClickedAddItem()).children("add item")
          )
        ),
        model.itemError !== null && model.itemError.cardId === id &&
          h.p.attr("role", "alert").attr("data-testid", "item-error").children(model.itemError.message)
      )
    }

    return h.div.class("board-page").children(
      h.div.class("columns").attr("style", "display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start").children(columns.map((col) => column(col))),
      model.moveError !== null && h.p.attr("role", "alert").attr("data-testid", "move-error").children(model.moveError),
      model.addError !== null && h.p.attr("role", "alert").attr("data-testid", "add-error").children(model.addError),
      model.archiveError !== null &&
        h.p.attr("role", "alert").attr("data-testid", "archive-error").children(model.archiveError),
      h.aside.class("detail").attr("style", "margin-top: 12px; border: 1px solid #dfe1e6; border-radius: 6px; padding: 8px").attr("data-testid", "detail").children(detail())
    )
  }
})

export const Board = BoardNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(FetchCards.layer, FetchChecklist.layer, SendWrite.layer).pipe(Layer.provide(BoardApi.layer))
  )
)
