import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BoardApi } from "../services/BoardApi.ts"
import {
  confirm,
  drop,
  findOp,
  findShown,
  progressOf,
  receiveChecklist,
  shownBoard,
  shownItems,
  type ShownBoard,
  type ShownCard
} from "./logic.ts"
import {
  BoardModel,
  Card,
  Column,
  columnName,
  columns,
  Direction,
  Item,
  type Op,
  type Selection
} from "./model.ts"

export const BoardMessage = UiSchema.TaggedEnum({
  SucceededFetchCards: { column: Column, request: Schema.Number, cards: Schema.Array(Card) },
  FailedFetchCards: { column: Column, request: Schema.Number, reason: Schema.String },
  ClickedRetry: { column: Column },
  ClickedMove: { id: Schema.Number, direction: Direction },
  SucceededMoveCard: { opId: Schema.Number },
  FailedMoveCard: { opId: Schema.Number, reason: Schema.String },
  UpdatedNewCard: { value: Schema.String },
  ClickedAddCard: {},
  SucceededAddCard: { opId: Schema.Number, id: Schema.Number, title: Schema.String },
  FailedAddCard: { opId: Schema.Number, reason: Schema.String },
  ClickedCard: { id: Schema.Number },
  UpdatedTitleInput: { value: Schema.String },
  ClickedRename: {},
  SucceededRenameCard: { opId: Schema.Number, title: Schema.String },
  FailedRenameCard: { opId: Schema.Number, reason: Schema.String },
  ClickedArchive: {},
  SucceededArchiveCard: { opId: Schema.Number },
  FailedArchiveCard: { opId: Schema.Number, reason: Schema.String },
  SucceededFetchChecklist: { cardId: Schema.Number, request: Schema.Number, items: Schema.Array(Item) },
  FailedFetchChecklist: { cardId: Schema.Number, request: Schema.Number, reason: Schema.String },
  ClickedToggle: { itemId: Schema.Number },
  SucceededToggleItem: { opId: Schema.Number, done: Schema.Boolean },
  FailedToggleItem: { opId: Schema.Number, reason: Schema.String },
  UpdatedItemInput: { value: Schema.String },
  ClickedAddItem: {},
  SucceededAddItem: { opId: Schema.Number, item: Item },
  FailedAddItem: { opId: Schema.Number, reason: Schema.String }
})
type BoardMessage = typeof BoardMessage.Type

// Commands: each calls the API once and answers with one of the board's messages.

class FetchCards extends Command.Service<FetchCards>()("board/FetchCards", {
  args: { column: Column, request: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ column, request }) =>
      api.fetchCards(column).pipe(Effect.match({
        onSuccess: (cards) => BoardMessage.SucceededFetchCards({ column, request, cards }),
        onFailure: ({ message }) => BoardMessage.FailedFetchCards({ column, request, reason: message })
      }))
  }))
}

class MoveCard extends Command.Service<MoveCard>()("board/MoveCard", {
  args: { opId: Schema.Number, id: Schema.Number, column: Column, index: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, id, column, index }) =>
      api.moveCard(id, column, index).pipe(Effect.match({
        onSuccess: () => BoardMessage.SucceededMoveCard({ opId }),
        onFailure: ({ message }) => BoardMessage.FailedMoveCard({ opId, reason: message })
      }))
  }))
}

class AddCard extends Command.Service<AddCard>()("board/AddCard", {
  args: { opId: Schema.Number, title: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, title }) =>
      api.addCard("todo", title).pipe(Effect.match({
        onSuccess: (card) => BoardMessage.SucceededAddCard({ opId, id: card.id, title: card.title }),
        onFailure: ({ message }) => BoardMessage.FailedAddCard({ opId, reason: message })
      }))
  }))
}

class RenameCard extends Command.Service<RenameCard>()("board/RenameCard", {
  args: { opId: Schema.Number, id: Schema.Number, title: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, id, title }) =>
      api.renameCard(id, title).pipe(Effect.match({
        onSuccess: (card) => BoardMessage.SucceededRenameCard({ opId, title: card.title }),
        onFailure: ({ message }) => BoardMessage.FailedRenameCard({ opId, reason: message })
      }))
  }))
}

class ArchiveCard extends Command.Service<ArchiveCard>()("board/ArchiveCard", {
  args: { opId: Schema.Number, id: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, id }) =>
      api.archiveCard(id).pipe(Effect.match({
        onSuccess: () => BoardMessage.SucceededArchiveCard({ opId }),
        onFailure: ({ message }) => BoardMessage.FailedArchiveCard({ opId, reason: message })
      }))
  }))
}

class FetchChecklist extends Command.Service<FetchChecklist>()("board/FetchChecklist", {
  args: { cardId: Schema.Number, request: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ cardId, request }) =>
      api.fetchChecklist(cardId).pipe(Effect.match({
        onSuccess: (items) => BoardMessage.SucceededFetchChecklist({ cardId, request, items }),
        onFailure: ({ message }) => BoardMessage.FailedFetchChecklist({ cardId, request, reason: message })
      }))
  }))
}

class ToggleItem extends Command.Service<ToggleItem>()("board/ToggleItem", {
  args: { opId: Schema.Number, cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, cardId, itemId, done }) =>
      api.toggleItem(cardId, itemId, done).pipe(Effect.match({
        onSuccess: (item) => BoardMessage.SucceededToggleItem({ opId, done: item.done }),
        onFailure: ({ message }) => BoardMessage.FailedToggleItem({ opId, reason: message })
      }))
  }))
}

class AddItem extends Command.Service<AddItem>()("board/AddItem", {
  args: { opId: Schema.Number, cardId: Schema.Number, text: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, cardId, text }) =>
      api.addItem(cardId, text).pipe(Effect.match({
        onSuccess: (item) => BoardMessage.SucceededAddItem({ opId, item }),
        onFailure: ({ message }) => BoardMessage.FailedAddItem({ opId, reason: message })
      }))
  }))
}

// Rules shared by update and view.

const WIP_LIMIT = 3

/** Where a move button would put the card, or undefined when it has nowhere to go. */
const moveTarget = (
  board: ShownBoard,
  column: Column,
  index: number,
  direction: Direction
): { column: Column; index: number } | undefined => {
  const list = board[column]
  if (list === null) return undefined
  switch (direction) {
    case "up":
      return index > 0 ? { column, index: index - 1 } : undefined
    case "down":
      return index < list.length - 1 ? { column, index: index + 1 } : undefined
    case "left":
    case "right": {
      const next = columns[columns.indexOf(column) + (direction === "left" ? -1 : 1)]
      if (next === undefined) return undefined
      const target = board[next]
      // A column that hasn't loaded has no bottom to move to yet.
      return target === null ? { column: next, index: -1 } : { column: next, index: target.length }
    }
  }
}

/** Whether a move is blocked: its column hasn't loaded, or it would overfill Doing. */
const moveBlocked = (board: ShownBoard, from: Column, to: { column: Column; index: number }): boolean =>
  to.index < 0 ||
  (to.column === "doing" && from !== "doing" && (board.doing?.length ?? WIP_LIMIT) >= WIP_LIMIT)

const nonEmpty = (text: string): string | undefined => {
  const trimmed = text.trim()
  return trimmed === "" ? undefined : trimmed
}

const evolveSelection = (model: BoardModel, f: (selection: Selection) => Selection): BoardModel =>
  model.selection === null ? model : { ...model, selection: f(model.selection) }

/** Sets an error on the detail, if the card it is about is still the one selected. */
const detailError = (
  model: BoardModel,
  cardId: number | undefined,
  field: "renameError" | "itemError",
  reason: string
): BoardModel =>
  model.selection !== null && model.selection.cardId === cardId
    ? evolveSelection(model, (s) => ({ ...s, [field]: `${field === "renameError" ? "rename" : "item"} error: ${reason}` }))
    : model

const opCard = (op: Op | undefined): number | undefined =>
  op === undefined ? undefined : op._tag === "Toggle" || op._tag === "AddItem" ? op.cardId : "id" in op ? op.id : undefined

const BoardDef = Html.component({
  name: "Board",
  model: BoardModel,
  message: BoardMessage
})

export const BoardNoDeps = BoardDef.make({
  init: ($) =>
    $.set({
      columns: { todo: { _tag: "Loading" }, doing: { _tag: "Loading" }, done: { _tag: "Loading" } },
      requests: { todo: 0, doing: 0, done: 0 },
      ops: [],
      checklists: [],
      nextId: 1,
      selection: null,
      newCard: "",
      moveError: null,
      addError: null,
      archiveError: null
    }).run(
      FetchCards.make({ column: "todo", request: 0 }),
      FetchCards.make({ column: "doing", request: 0 }),
      FetchCards.make({ column: "done", request: 0 })
    ),
  update: {
    SucceededFetchCards: ($, { cards, column, request }) =>
      request !== $.model.requests[column] ? $.model : $.evolve({
        columns: (cols) => ({ ...cols, [column]: { _tag: "Loaded", cards } })
      }),
    FailedFetchCards: ($, { column, reason, request }) =>
      request !== $.model.requests[column] ? $.model : $.evolve({
        columns: (cols) => ({ ...cols, [column]: { _tag: "Failed", message: reason } })
      }),
    ClickedRetry: ($, { column }) => {
      if ($.model.columns[column]._tag !== "Failed") return $.model
      const request = $.model.requests[column] + 1
      return $.evolve({
        columns: (cols) => ({ ...cols, [column]: { _tag: "Loading" } }),
        requests: (r) => ({ ...r, [column]: request })
      }).run(FetchCards.make({ column, request }))
    },

    ClickedMove: ($, { direction, id }) => {
      const board = shownBoard($.model)
      const at = findShown(board, id)
      if (at === undefined) return $.model
      const to = moveTarget(board, at.column, at.index, direction)
      if (to === undefined || moveBlocked(board, at.column, to)) return $.model
      const opId = $.model.nextId
      return $.evolve({
        nextId: opId + 1,
        moveError: null,
        ops: (ops) => [...ops, { _tag: "Move", opId, id, column: to.column, index: to.index, confirmed: false }]
      }).run(MoveCard.make({ opId, id, column: to.column, index: to.index }))
    },
    SucceededMoveCard: ($, { opId }) =>
      $.set(confirm($.model, opId, (op) => op._tag === "Move" ? { ...op, confirmed: true } : op)),
    FailedMoveCard: ($, { opId, reason }) =>
      $.set({ ...drop($.model, opId), moveError: `move error: ${reason}` }),

    UpdatedNewCard: ($, { value }) => $.evolve({ newCard: value }),
    ClickedAddCard: ($) => {
      const title = nonEmpty($.model.newCard)
      if (title === undefined || $.model.columns.todo._tag !== "Loaded") return $.model
      const opId = $.model.nextId
      return $.evolve({
        nextId: opId + 1,
        newCard: "",
        addError: null,
        ops: (ops) => [...ops, { _tag: "Add", opId, title, added: null }]
      }).run(AddCard.make({ opId, title }))
    },
    SucceededAddCard: ($, { id, opId, title }) =>
      $.set(confirm($.model, opId, (op) => op._tag === "Add" ? { ...op, added: { id, title } } : op)),
    FailedAddCard: ($, { opId, reason }) =>
      $.set({ ...drop($.model, opId), addError: `add error: ${reason}` }),

    ClickedCard: ($, { id }) => {
      if ($.model.selection?.cardId === id) return $.model
      const request = ($.model.selection?.request ?? 0) + 1
      return $.evolve({
        selection: {
          cardId: id,
          request,
          checklist: { _tag: "Loading" },
          titleInput: "",
          itemInput: "",
          renameError: null,
          itemError: null
        }
      }).run(FetchChecklist.make({ cardId: id, request }))
    },

    UpdatedTitleInput: ($, { value }) => $.set(evolveSelection($.model, (s) => ({ ...s, titleInput: value }))),
    ClickedRename: ($) => {
      const selection = $.model.selection
      if (selection === null) return $.model
      const title = nonEmpty(selection.titleInput)
      if (title === undefined || findShown(shownBoard($.model), selection.cardId) === undefined) return $.model
      const opId = $.model.nextId
      const id = selection.cardId
      return $.evolve({
        nextId: opId + 1,
        selection: { ...selection, renameError: null },
        ops: (ops) => [...ops, { _tag: "Rename", opId, id, title, confirmed: false }]
      }).run(RenameCard.make({ opId, id, title }))
    },
    SucceededRenameCard: ($, { opId, title }) =>
      $.set(confirm($.model, opId, (op) => op._tag === "Rename" ? { ...op, title, confirmed: true } : op)),
    FailedRenameCard: ($, { opId, reason }) =>
      $.set(detailError(drop($.model, opId), opCard(findOp($.model, opId)), "renameError", reason)),

    ClickedArchive: ($) => {
      const selection = $.model.selection
      if (selection === null || findShown(shownBoard($.model), selection.cardId) === undefined) return $.model
      const opId = $.model.nextId
      const id = selection.cardId
      return $.evolve({
        nextId: opId + 1,
        selection: null,
        archiveError: null,
        ops: (ops) => [...ops, { _tag: "Archive", opId, id, confirmed: false }]
      }).run(ArchiveCard.make({ opId, id }))
    },
    SucceededArchiveCard: ($, { opId }) =>
      $.set(confirm($.model, opId, (op) => op._tag === "Archive" ? { ...op, confirmed: true } : op)),
    FailedArchiveCard: ($, { opId, reason }) =>
      $.set({ ...drop($.model, opId), archiveError: `archive error: ${reason}` }),

    SucceededFetchChecklist: ($, { cardId, items, request }) => {
      const selection = $.model.selection
      if (selection === null || selection.cardId !== cardId || selection.request !== request) return $.model
      return $.set({
        ...receiveChecklist($.model, cardId, items),
        selection: { ...selection, checklist: { _tag: "Loaded" } }
      })
    },
    FailedFetchChecklist: ($, { cardId, reason, request }) => {
      const selection = $.model.selection
      if (selection === null || selection.cardId !== cardId || selection.request !== request) return $.model
      return $.evolve({ selection: { ...selection, checklist: { _tag: "Failed", message: reason } } })
    },

    ClickedToggle: ($, { itemId }) => {
      const selection = $.model.selection
      if (selection === null || selection.checklist._tag !== "Loaded") return $.model
      const cardId = selection.cardId
      const item = shownItems($.model, cardId).find((item) => item.id === itemId)
      if (item === undefined) return $.model
      const opId = $.model.nextId
      const done = !item.done
      return $.evolve({
        nextId: opId + 1,
        selection: { ...selection, itemError: null },
        ops: (ops) => [...ops, { _tag: "Toggle", opId, cardId, itemId, done, confirmed: false }]
      }).run(ToggleItem.make({ opId, cardId, itemId, done }))
    },
    SucceededToggleItem: ($, { done, opId }) =>
      $.set(confirm($.model, opId, (op) => op._tag === "Toggle" ? { ...op, done, confirmed: true } : op)),
    FailedToggleItem: ($, { opId, reason }) =>
      $.set(detailError(drop($.model, opId), opCard(findOp($.model, opId)), "itemError", reason)),

    UpdatedItemInput: ($, { value }) => $.set(evolveSelection($.model, (s) => ({ ...s, itemInput: value }))),
    ClickedAddItem: ($) => {
      const selection = $.model.selection
      if (selection === null || selection.checklist._tag !== "Loaded") return $.model
      const text = nonEmpty(selection.itemInput)
      if (text === undefined) return $.model
      const opId = $.model.nextId
      const cardId = selection.cardId
      return $.evolve({
        nextId: opId + 1,
        selection: { ...selection, itemInput: "", itemError: null },
        ops: (ops) => [...ops, { _tag: "AddItem", opId, cardId, text, added: null }]
      }).run(AddItem.make({ opId, cardId, text }))
    },
    SucceededAddItem: ($, { item, opId }) =>
      $.set(confirm($.model, opId, (op) => op._tag === "AddItem" ? { ...op, added: item } : op)),
    FailedAddItem: ($, { opId, reason }) =>
      $.set(detailError(drop($.model, opId), opCard(findOp($.model, opId)), "itemError", reason))
  },
  view: (h, model) => {
    const board = shownBoard(model)

    const cardRow = (column: Column, card: ShownCard, index: number) => {
      if (card.id === null) {
        return h.li.key(card.key).class("card", "pending").children(
          h.span.attr("data-testid", "card").children(`${card.title} (adding…)`)
        )
      }
      const id = card.id
      const selected = model.selection?.cardId === id
      const button = (direction: Direction, label: string) => {
        const to = moveTarget(board, column, index, direction)
        return to !== undefined &&
          h.button.attrs({ type: "button", "data-testid": direction, "aria-label": `Move ${direction}`, title: label })
            .class("move")
            .disabled(moveBlocked(board, column, to))
            .on("click", BoardMessage.ClickedMove({ id, direction }))
            .children(direction)
      }
      return h.li.key(card.key).class("card", selected && "selected").children(
        h.button.attrs({ type: "button", "data-testid": "card", "aria-pressed": selected ? "true" : "false" })
          .class("card-title")
          .on("click", BoardMessage.ClickedCard({ id }))
          .children(`#${id} ${card.title} · ${card.done}/${card.total}`),
        h.span.class("moves").children(
          button("left", "Move to the previous column"),
          button("right", "Move to the next column"),
          button("up", "Move up"),
          button("down", "Move down")
        )
      )
    }

    const columnView = (column: Column) => {
      const state = model.columns[column]
      const cards = board[column]
      return h.section.attr("data-testid", `col-${column}`).class("column").children(
        h.h2.attr("data-testid", `head-${column}`).children(
          cards === null ? columnName[column] : `${columnName[column]} (${cards.length})`
        ),
        state._tag === "Loading" && h.p.class("status").children("loading"),
        state._tag === "Failed" && h.div.attr("role", "alert").children(
          h.p(`error: ${state.message}`),
          h.button.attrs({ type: "button", "data-testid": `retry-${column}` })
            .on("click", BoardMessage.ClickedRetry({ column }))
            .children("retry")
        ),
        cards !== null && h.ul.class("cards").children(cards.map((card, index) => cardRow(column, card, index))),
        column === "todo" && h.form.class("add-card").on("submit", BoardMessage.ClickedAddCard()).children(
          h.input.attrs({ "data-testid": "new-card", "aria-label": "New card title", placeholder: "New card" })
            .value(model.newCard)
            .on("input", ({ value }) => BoardMessage.UpdatedNewCard({ value })),
          h.button.attrs({ type: "submit", "data-testid": "add-card" })
            .disabled(cards === null)
            .children("add")
        )
      )
    }

    const detailView = () => {
      const selection = model.selection
      const at = selection === null ? undefined : findShown(board, selection.cardId)
      if (selection === null || at === undefined) {
        return h.aside.attr("data-testid", "detail").class("detail").children(h.p("select a card"))
      }
      const cardId = selection.cardId
      const items = shownItems(model, cardId)
      const progress = progressOf(items)
      const checklist = selection.checklist
      return h.aside.attr("data-testid", "detail").class("detail").children(
        h.h2(`#${cardId} ${at.card.title}`),
        h.p(`in ${columnName[at.column]}`),
        h.form.class("rename").on("submit", BoardMessage.ClickedRename()).children(
          h.input.attrs({ "data-testid": "title-input", "aria-label": "New title", placeholder: "New title" })
            .value(selection.titleInput)
            .on("input", ({ value }) => BoardMessage.UpdatedTitleInput({ value })),
          h.button.attrs({ type: "submit", "data-testid": "rename" }).children("rename")
        ),
        selection.renameError !== null && h.p.attr("role", "alert").children(selection.renameError),
        h.button.attrs({ type: "button", "data-testid": "archive" })
          .on("click", BoardMessage.ClickedArchive())
          .children("archive"),
        h.section.attr("data-testid", "checklist").class("checklist").children(
          checklist._tag === "Loading" && h.p("loading checklist"),
          checklist._tag === "Failed" && h.p.attr("role", "alert").children(`checklist error: ${checklist.message}`),
          checklist._tag === "Loaded" && [
            h.ul(items.map((item) => {
              const itemId = item.id
              return h.li.key(item.key).children(
                h.span.attr("data-testid", "item").children(
                  `[${item.done ? "x" : " "}] ${item.text}${itemId === null ? " (adding…)" : ""}`
                ),
                itemId !== null && h.button.attrs({ type: "button", "data-testid": "toggle" })
                  .on("click", BoardMessage.ClickedToggle({ itemId }))
                  .children("toggle")
              )
            })),
            h.p.attr("data-testid", "progress").children(`${progress.done}/${progress.total} done`),
            h.form.class("add-item").on("submit", BoardMessage.ClickedAddItem()).children(
              h.input.attrs({ "data-testid": "item-input", "aria-label": "New item", placeholder: "New item" })
                .value(selection.itemInput)
                .on("input", ({ value }) => BoardMessage.UpdatedItemInput({ value })),
              h.button.attrs({ type: "submit", "data-testid": "add-item" }).children("add item")
            )
          ]
        ),
        selection.itemError !== null && h.p.attr("role", "alert").children(selection.itemError)
      )
    }

    return h.div.class("board-page").children(
      model.moveError !== null && h.p.attrs({ "data-testid": "move-error", role: "alert" }).children(model.moveError),
      model.addError !== null && h.p.attrs({ "data-testid": "add-error", role: "alert" }).children(model.addError),
      model.archiveError !== null &&
        h.p.attrs({ "data-testid": "archive-error", role: "alert" }).children(model.archiveError),
      h.div.class("board").children(
        h.div.class("columns").children(columns.map(columnView)),
        detailView()
      )
    )
  }
})

export const Board = BoardNoDeps.pipe(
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
