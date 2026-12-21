import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Board } from "../board/Board.ts"
import { Card, Column, columnName, columns, doingLimit, Item } from "../domain/Board.ts"
import {
  cardLabel,
  ChecklistState,
  type Columns,
  ColumnState,
  confirmCard,
  itemLabel,
  Op,
  type ShownCard,
  shownColumns,
  shownItems
} from "../domain/BoardState.ts"

const Direction = Schema.Literals(["left", "right", "up", "down"])
type Direction = typeof Direction.Type

export const BoardPageMessage = UiSchema.TaggedEnum({
  ClickedRetry: { column: Column },
  ClickedMove: { id: Schema.Number, direction: Direction },
  UpdatedNewCard: { title: Schema.String },
  SubmittedNewCard: {},
  ClickedCard: { id: Schema.Number },
  UpdatedTitle: { title: Schema.String },
  SubmittedRename: {},
  ClickedArchive: {},
  ClickedToggle: { itemId: Schema.Number },
  UpdatedItemText: { text: Schema.String },
  SubmittedItem: {},
  LoadedColumn: { column: Column, gen: Schema.Number, cards: Schema.Array(Card) },
  FailedLoadColumn: { column: Column, gen: Schema.Number, message: Schema.String },
  LoadedChecklist: { cardId: Schema.Number, gen: Schema.Number, items: Schema.Array(Item) },
  FailedLoadChecklist: { cardId: Schema.Number, gen: Schema.Number, message: Schema.String },
  SucceededWrite: {
    opId: Schema.Number,
    id: Schema.optional(Schema.Number),
    title: Schema.optional(Schema.String),
    index: Schema.optional(Schema.Number),
    item: Schema.optional(Item)
  },
  FailedWrite: { opId: Schema.Number, message: Schema.String }
})
type BoardPageMessage = typeof BoardPageMessage.Type

// Reads. Each answer carries the fetch it answers, so a late answer to an
// older fetch is dropped.
class FetchCards extends Command.Service<FetchCards>()("board/FetchCards", {
  args: { column: Column, gen: Schema.Number },
  success: BoardPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const board = yield* Board
    return ({ column, gen }) =>
      board.fetchCards(column).pipe(Effect.match({
        onSuccess: (cards) => BoardPageMessage.LoadedColumn({ column, gen, cards }),
        onFailure: ({ message }) => BoardPageMessage.FailedLoadColumn({ column, gen, message })
      }))
  }))
}

class FetchChecklist extends Command.Service<FetchChecklist>()("board/FetchChecklist", {
  args: { cardId: Schema.Number, gen: Schema.Number },
  success: BoardPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const board = yield* Board
    return ({ cardId, gen }) =>
      board.fetchChecklist(cardId).pipe(Effect.match({
        onSuccess: (items) => BoardPageMessage.LoadedChecklist({ cardId, gen, items }),
        onFailure: ({ message }) => BoardPageMessage.FailedLoadChecklist({ cardId, gen, message })
      }))
  }))
}

// Writes. One Command sends whichever write an op stands for, and answers
// with the op's id.
class SendWrite extends Command.Service<SendWrite>()("board/SendWrite", {
  args: { op: Op },
  success: BoardPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const board = yield* Board
    return ({ op }) => {
      const opId = op.opId
      const sent = (() => {
        switch (op._tag) {
          case "Move":
            return board.moveCard(op.id, op.column, op.index).pipe(
              Effect.map((r) => BoardPageMessage.SucceededWrite({ opId, index: r.index }))
            )
          case "Add":
            return board.addCard("todo", op.title).pipe(
              Effect.map((r) => BoardPageMessage.SucceededWrite({ opId, id: r.id, title: r.title }))
            )
          case "Rename":
            return board.renameCard(op.id, op.title).pipe(
              Effect.map((r) => BoardPageMessage.SucceededWrite({ opId, title: r.title }))
            )
          case "Archive":
            return board.archiveCard(op.id).pipe(Effect.as(BoardPageMessage.SucceededWrite({ opId })))
          case "Toggle":
            return board.toggleItem(op.cardId, op.itemId, op.done).pipe(
              Effect.as(BoardPageMessage.SucceededWrite({ opId }))
            )
          case "AddItem":
            return board.addItem(op.cardId, op.text).pipe(
              Effect.map((item) => BoardPageMessage.SucceededWrite({ opId, item }))
            )
        }
      })()
      return sent.pipe(
        Effect.catch(({ message }) => Effect.succeed(BoardPageMessage.FailedWrite({ opId, message })))
      )
    }
  }))
}

const BoardPageModel = Schema.Struct({
  todo: ColumnState,
  doing: ColumnState,
  done: ColumnState,
  ops: Schema.Array(Op),
  // Op ids and fetch generations, from one counter.
  seq: Schema.Number,
  selected: Schema.NullOr(Schema.Number),
  checklist: Schema.NullOr(ChecklistState),
  newCard: Schema.String,
  titleInput: Schema.String,
  itemInput: Schema.String,
  moveError: Schema.NullOr(Schema.String),
  addError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  itemError: Schema.NullOr(Schema.String),
  // Reload once no write is out: the board, and the checklists of these cards.
  reloadCards: Schema.Boolean,
  reloadChecklists: Schema.Array(Schema.Number)
})
type BoardPageModel = typeof BoardPageModel.Type

type Cmd = ReturnType<typeof FetchCards.make> | ReturnType<typeof FetchChecklist.make> | ReturnType<typeof SendWrite.make>

const loadingColumn = (gen: number): ColumnState => ({ status: "loading", error: "", cards: [], gen })

const withColumn = (model: BoardPageModel, column: Column, state: ColumnState): BoardPageModel =>
  ({ ...model, [column]: state }) as BoardPageModel

const loadedChecklist = (model: BoardPageModel) =>
  model.checklist !== null && model.checklist.status === "ready" ? model.checklist : null

const baseOf = (model: BoardPageModel): Columns<ReadonlyArray<Card>> => ({
  todo: model.todo.cards,
  doing: model.doing.cards,
  done: model.done.cards
})

const shownOf = (model: BoardPageModel) => shownColumns(baseOf(model), model.ops, loadedChecklist(model))

const locateShown = (cols: Columns<ReadonlyArray<ShownCard>>, id: number) => {
  for (const column of columns) {
    const index = cols[column].findIndex((c) => c.id === id)
    if (index >= 0) return { column, index, card: cols[column][index]! }
  }
  return null
}

const neighbour = (column: Column, step: -1 | 1): Column | null => {
  const i = columns.indexOf(column) + step
  return i >= 0 && i < columns.length ? columns[i]! : null
}

/** Whether a card in `from` may go to `to`: loaded, and Doing not full. */
const canEnter = (model: BoardPageModel, cols: Columns<ReadonlyArray<ShownCard>>, from: Column, to: Column) =>
  model[to].status === "ready" && (to !== "doing" || from === "doing" || cols.doing.length < doingLimit)

/** Starts a write: lays it over the board and sends it. */
const startWrite = (model: BoardPageModel, make: (opId: number) => Op): [BoardPageModel, Array<Cmd>] => {
  const op = make(model.seq)
  return [{ ...model, seq: model.seq + 1, ops: [...model.ops, op] }, [SendWrite.make({ op })]]
}

/** Once no write is out, reloads what the writes may have changed (others share the board). */
const reloadIfQuiet = (model: BoardPageModel): [BoardPageModel, Array<Cmd>] => {
  if (model.ops.length > 0) return [model, []]
  const commands: Array<Cmd> = []
  let next = model
  if (next.reloadCards) {
    for (const column of columns) {
      if (next[column].status !== "ready") continue
      const gen = next.seq
      next = withColumn({ ...next, seq: gen + 1 }, column, { ...next[column], gen })
      commands.push(FetchCards.make({ column, gen }))
    }
  }
  const checklist = next.checklist
  if (checklist !== null && checklist.status === "ready" && next.reloadChecklists.includes(checklist.cardId)) {
    const gen = next.seq
    next = { ...next, seq: gen + 1, checklist: { ...checklist, gen } }
    commands.push(FetchChecklist.make({ cardId: checklist.cardId, gen }))
  }
  return [{ ...next, reloadCards: false, reloadChecklists: [] }, commands]
}

/** Answers to fetches sent before an accepted write may predate it: drop them. */
const invalidateReads = (model: BoardPageModel, checklistOf: number | null): BoardPageModel => {
  let next = model
  for (const column of columns) {
    if (next[column].status === "ready") {
      next = withColumn({ ...next, seq: next.seq + 1 }, column, { ...next[column], gen: next.seq })
    }
  }
  const checklist = next.checklist
  if (checklist !== null && checklist.status === "ready" && checklist.cardId === checklistOf) {
    next = { ...next, seq: next.seq + 1, checklist: { ...checklist, gen: next.seq } }
  }
  return next
}

const checklistCardOf = (op: Op): number | null =>
  op._tag === "Toggle" || op._tag === "AddItem" ? op.cardId : null

const BoardPageDef = Html.component({
  name: "BoardPage",
  model: BoardPageModel,
  message: BoardPageMessage
})

export const BoardPageNoDeps = BoardPageDef.make({
  init: ($) =>
    $.set({
      todo: loadingColumn(0),
      doing: loadingColumn(1),
      done: loadingColumn(2),
      ops: [],
      seq: 3,
      selected: null,
      checklist: null,
      newCard: "",
      titleInput: "",
      itemInput: "",
      moveError: null,
      addError: null,
      archiveError: null,
      renameError: null,
      itemError: null,
      reloadCards: false,
      reloadChecklists: []
    }).run(
      FetchCards.make({ column: "todo", gen: 0 }),
      FetchCards.make({ column: "doing", gen: 1 }),
      FetchCards.make({ column: "done", gen: 2 })
    ),
  update: {
    ClickedRetry: ($, { column }) => {
      if ($.model[column].status !== "error") return $.model
      const gen = $.model.seq
      return $.set(withColumn({ ...$.model, seq: gen + 1 }, column, loadingColumn(gen)))
        .run(FetchCards.make({ column, gen }))
    },
    LoadedColumn: ($, { cards, column, gen }) =>
      $.model[column].gen !== gen
        ? $.model
        : $.set(withColumn($.model, column, { status: "ready", error: "", cards, gen })),
    FailedLoadColumn: ($, { column, gen, message }) => {
      const state = $.model[column]
      // A failed reload keeps the cards on screen; only a first load shows the error.
      if (state.gen !== gen || state.status !== "loading") return $.model
      return $.set(withColumn($.model, column, { ...state, status: "error", error: message }))
    },

    ClickedMove: ($, { direction, id }) => {
      const cols = shownOf($.model)
      const at = locateShown(cols, id)
      if (at === null) return $.model
      let column: Column
      let index: number
      if (direction === "left" || direction === "right") {
        const to = neighbour(at.column, direction === "left" ? -1 : 1)
        if (to === null || !canEnter($.model, cols, at.column, to)) return $.model
        column = to
        index = cols[to].length
      } else {
        index = at.index + (direction === "up" ? -1 : 1)
        if (index < 0 || index >= cols[at.column].length) return $.model
        column = at.column
      }
      const [model, commands] = startWrite({ ...$.model, moveError: null }, (opId) => ({
        _tag: "Move",
        opId,
        id,
        column,
        index
      }))
      return $.set(model).run(...commands)
    },

    UpdatedNewCard: ($, { title }) => $.evolve({ newCard: title }),
    SubmittedNewCard: ($) => {
      const title = $.model.newCard.trim()
      if (title === "" || $.model.todo.status !== "ready") return $.model
      const [model, commands] = startWrite(
        { ...$.model, newCard: "", addError: null },
        (opId) => ({ _tag: "Add", opId, title })
      )
      return $.set(model).run(...commands)
    },

    ClickedCard: ($, { id }) => {
      if ($.model.selected === id) return $.model
      const gen = $.model.seq
      return $.evolve({
        seq: gen + 1,
        selected: id,
        checklist: { cardId: id, status: "loading", error: "", items: [], gen },
        titleInput: "",
        itemInput: "",
        renameError: null,
        itemError: null
      }).run(FetchChecklist.make({ cardId: id, gen }))
    },
    UpdatedTitle: ($, { title }) => $.evolve({ titleInput: title }),
    SubmittedRename: ($) => {
      const id = $.model.selected
      const title = $.model.titleInput.trim()
      if (id === null || title === "") return $.model
      const [model, commands] = startWrite(
        { ...$.model, renameError: null },
        (opId) => ({ _tag: "Rename", opId, id, title })
      )
      return $.set(model).run(...commands)
    },
    ClickedArchive: ($) => {
      const id = $.model.selected
      if (id === null) return $.model
      const [model, commands] = startWrite(
        {
          ...$.model,
          selected: null,
          checklist: null,
          titleInput: "",
          itemInput: "",
          renameError: null,
          itemError: null,
          archiveError: null
        },
        (opId) => ({ _tag: "Archive", opId, id })
      )
      return $.set(model).run(...commands)
    },

    LoadedChecklist: ($, { cardId, gen, items }) => {
      const checklist = $.model.checklist
      if (checklist === null || checklist.cardId !== cardId || checklist.gen !== gen) return $.model
      return $.evolve({ checklist: { ...checklist, status: "ready", error: "", items } })
    },
    FailedLoadChecklist: ($, { cardId, gen, message }) => {
      const checklist = $.model.checklist
      if (checklist === null || checklist.cardId !== cardId || checklist.gen !== gen) return $.model
      if (checklist.status !== "loading") return $.model
      return $.evolve({ checklist: { ...checklist, status: "error", error: message } })
    },
    ClickedToggle: ($, { itemId }) => {
      const checklist = $.model.checklist
      if (checklist === null || checklist.status !== "ready") return $.model
      const cardId = checklist.cardId
      const item = shownItems(checklist.items, cardId, $.model.ops).find((i) => i.id === itemId)
      if (item === undefined) return $.model
      const done = !item.done
      const [model, commands] = startWrite(
        { ...$.model, itemError: null },
        (opId) => ({ _tag: "Toggle", opId, cardId, itemId, done, before: item.done })
      )
      return $.set(model).run(...commands)
    },
    UpdatedItemText: ($, { text }) => $.evolve({ itemInput: text }),
    SubmittedItem: ($) => {
      const checklist = $.model.checklist
      const text = $.model.itemInput.trim()
      if (checklist === null || checklist.status !== "ready" || text === "") return $.model
      const cardId = checklist.cardId
      const [model, commands] = startWrite(
        { ...$.model, itemInput: "", itemError: null },
        (opId) => ({ _tag: "AddItem", opId, cardId, text })
      )
      return $.set(model).run(...commands)
    },

    SucceededWrite: ($, answer) => {
      const op = $.model.ops.find((o) => o.opId === answer.opId)
      if (op === undefined) return $.model
      const base = confirmCard(baseOf($.model), op, loadedChecklist($.model), answer)
      const cardOfList = checklistCardOf(op)
      let checklist = $.model.checklist
      if (checklist !== null && checklist.cardId === cardOfList) {
        if (op._tag === "Toggle") {
          checklist = {
            ...checklist,
            items: checklist.items.map((i) => i.id === op.itemId ? { ...i, done: op.done } : i)
          }
        } else if (op._tag === "AddItem" && answer.item !== undefined) {
          const item = answer.item
          checklist = {
            ...checklist,
            items: checklist.items.some((i) => i.id === item.id) ? checklist.items : [...checklist.items, item]
          }
        }
      }
      const confirmed = invalidateReads({
        ...$.model,
        todo: { ...$.model.todo, cards: base.todo },
        doing: { ...$.model.doing, cards: base.doing },
        done: { ...$.model.done, cards: base.done },
        checklist,
        ops: $.model.ops.filter((o) => o.opId !== op.opId),
        reloadCards: true,
        reloadChecklists: cardOfList === null ? $.model.reloadChecklists : [...$.model.reloadChecklists, cardOfList]
      }, cardOfList)
      const [model, commands] = reloadIfQuiet(confirmed)
      return $.set(model).run(...commands)
    },
    FailedWrite: ($, { message, opId }) => {
      const op = $.model.ops.find((o) => o.opId === opId)
      if (op === undefined) return $.model
      const selected = $.model.selected
      const cardOfList = checklistCardOf(op)
      const errors: Partial<BoardPageModel> = op._tag === "Move"
        ? { moveError: message }
        : op._tag === "Add"
        ? { addError: message }
        : op._tag === "Archive"
        ? { archiveError: message }
        : op._tag === "Rename"
        ? (op.id === selected ? { renameError: message } : {})
        : (op.cardId === selected ? { itemError: message } : {})
      const [model, commands] = reloadIfQuiet({
        ...$.model,
        ...errors,
        ops: $.model.ops.filter((o) => o.opId !== opId),
        // The server may have declined because someone else changed the board.
        reloadCards: true,
        reloadChecklists: cardOfList === null ? $.model.reloadChecklists : [...$.model.reloadChecklists, cardOfList]
      })
      return $.set(model).run(...commands)
    }
  },
  view: (h, model) => {
    const cols = shownOf(model)
    const selected = model.selected === null ? null : locateShown(cols, model.selected)

    const columnView = (column: Column) => {
      const state = model[column]
      const shown = cols[column]
      const heading = state.status === "ready" ? `${columnName(column)} (${shown.length})` : columnName(column)
      const left = neighbour(column, -1)
      const right = neighbour(column, 1)
      const moveButton = (card: ShownCard & { id: number }, direction: Direction, label: string, enabled: boolean) =>
        h.button.attrs({ type: "button", "data-testid": direction, "aria-label": `Move #${card.id} ${direction}` })
          .disabled(!enabled)
          .on("click", BoardPageMessage.ClickedMove({ id: card.id, direction }))
          .children(label)

      const cardRow = (card: ShownCard, index: number) => {
        if (card.id === null) {
          return h.li.key(card.key).class("card", "pending").children(
            h.span.attr("data-testid", "card").children(cardLabel(card))
          )
        }
        const real = card as ShownCard & { id: number }
        return h.li.key(card.key).class("card", model.selected === card.id && "selected").children(
          h.button.attrs({ type: "button", "data-testid": "card", "aria-pressed": model.selected === card.id ? "true" : "false" })
            .class("card-title")
            .on("click", BoardPageMessage.ClickedCard({ id: real.id }))
            .children(cardLabel(card)),
          h.span.class("moves").children(
            left !== null && moveButton(real, "left", "←", canEnter(model, cols, column, left)),
            index > 0 && moveButton(real, "up", "↑", true),
            index < shown.length - 1 && moveButton(real, "down", "↓", true),
            right !== null && moveButton(real, "right", "→", canEnter(model, cols, column, right))
          )
        )
      }

      return h.section.key(column).attrs({ "data-testid": `col-${column}`, "aria-labelledby": `head-${column}` })
        .class("column").children(
          h.h2.attrs({ "data-testid": `head-${column}`, id: `head-${column}` }).children(heading),
          state.status === "loading" && h.p.attr("role", "status").children("loading"),
          state.status === "error" && h.div.attr("role", "alert").children(
            h.p(`error: ${state.error}`),
            h.button.attrs({ type: "button", "data-testid": `retry-${column}` })
              .on("click", BoardPageMessage.ClickedRetry({ column }))
              .children("Retry")
          ),
          state.status === "ready" && h.ul.class("cards").children(shown.map(cardRow)),
          column === "todo" && h.form.class("add-card").on("submit", BoardPageMessage.SubmittedNewCard()).children(
            h.input.attrs({ "data-testid": "new-card", "aria-label": "New card title", placeholder: "New card" })
              .value(model.newCard)
              .on("input", ({ value }) => BoardPageMessage.UpdatedNewCard({ title: value })),
            h.button.attrs({ type: "submit", "data-testid": "add-card" })
              .disabled(state.status !== "ready")
              .children("Add")
          ),
          column === "todo" && model.addError !== null &&
            h.p.attrs({ "data-testid": "add-error", role: "alert" }).children(`add error: ${model.addError}`)
        )
    }

    const checklistView = () => {
      const checklist = model.checklist
      if (checklist === null) return null
      const items = shownItems(checklist.items, checklist.cardId, model.ops)
      const done = items.filter((i) => i.done).length
      return h.section.attr("data-testid", "checklist").class("checklist").children(
        h.h3("Checklist"),
        checklist.status === "loading" && h.p.attr("role", "status").children("loading checklist"),
        checklist.status === "error" &&
          h.p.attr("role", "alert").children(`checklist error: ${checklist.error}`),
        checklist.status === "ready" && h.ul.children(items.map((item) =>
          h.li.key(item.key).children(
            h.span.attr("data-testid", "item").children(itemLabel(item)),
            item.id !== null && h.button.attrs({ type: "button", "data-testid": "toggle", "aria-label": `Toggle ${item.text}` })
              .on("click", BoardPageMessage.ClickedToggle({ itemId: item.id }))
              .children("toggle")
          )
        )),
        checklist.status === "ready" && h.p.attr("data-testid", "progress").children(`${done}/${items.length} done`),
        h.form.on("submit", BoardPageMessage.SubmittedItem()).children(
          h.input.attrs({ "data-testid": "item-input", "aria-label": "New item", placeholder: "New item" })
            .value(model.itemInput)
            .on("input", ({ value }) => BoardPageMessage.UpdatedItemText({ text: value })),
          h.button.attrs({ type: "submit", "data-testid": "add-item" })
            .disabled(checklist.status !== "ready")
            .children("Add item")
        )
      )
    }

    const detailView = () => {
      if (selected === null) return h.p("select a card")
      const card = selected.card
      return h.div(
        h.h2(`#${card.id} ${card.title}`),
        h.p(`in ${columnName(selected.column)}`),
        h.form.on("submit", BoardPageMessage.SubmittedRename()).children(
          h.input.attrs({ "data-testid": "title-input", "aria-label": "New title", placeholder: "New title" })
            .value(model.titleInput)
            .on("input", ({ value }) => BoardPageMessage.UpdatedTitle({ title: value })),
          h.button.attrs({ type: "submit", "data-testid": "rename" }).children("Rename")
        ),
        model.renameError !== null && h.p.attr("role", "alert").children(`rename error: ${model.renameError}`),
        h.button.attrs({ type: "button", "data-testid": "archive" })
          .on("click", BoardPageMessage.ClickedArchive())
          .children("Archive"),
        checklistView(),
        model.itemError !== null && h.p.attr("role", "alert").children(`item error: ${model.itemError}`)
      )
    }

    return h.div.class("board-page").children(
      model.moveError !== null &&
        h.p.attrs({ "data-testid": "move-error", role: "alert" }).children(`move error: ${model.moveError}`),
      model.archiveError !== null &&
        h.p.attrs({ "data-testid": "archive-error", role: "alert" }).children(`archive error: ${model.archiveError}`),
      h.div.class("columns").children(columns.map(columnView)),
      h.aside.attrs({ "data-testid": "detail", "aria-label": "Card detail" }).class("detail").children(detailView())
    )
  }
})

export const BoardPage = BoardPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(FetchCards.layer, FetchChecklist.layer, SendWrite.layer).pipe(Layer.provide(Board.layer))
  )
)
