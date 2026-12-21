import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BoardApi, Card, Column, COLUMN_NAMES, COLUMNS, Item } from "./backend.ts"
import {
  BoardModel,
  Checklist,
  ColState,
  collapse,
  dropOp,
  findOp,
  locate,
  Op,
  realCount,
  replaceOp,
  type Row,
  shown,
  withItems
} from "./boardModel.ts"

export const WIP_LIMIT = 3

const Direction = Schema.Literals(["left", "right", "up", "down"])
type Direction = typeof Direction.Type

export const BoardMessage = UiSchema.TaggedEnum({
  // columns
  SucceededFetchCards: { column: Column, req: Schema.Number, epoch: Schema.Number, cards: Schema.Array(Card) },
  FailedFetchCards: { column: Column, req: Schema.Number, message: Schema.String },
  ClickedRetry: { column: Column },
  // moving
  ClickedMove: { cardId: Schema.Number, direction: Direction },
  SucceededMoveCard: { opId: Schema.Number, column: Schema.String, index: Schema.Number },
  FailedMoveCard: { opId: Schema.Number, message: Schema.String },
  // adding
  UpdatedNewCard: { value: Schema.String },
  ClickedAddCard: {},
  SucceededAddCard: { opId: Schema.Number, id: Schema.Number, title: Schema.String },
  FailedAddCard: { opId: Schema.Number, message: Schema.String },
  // the detail
  ClickedCard: { cardId: Schema.Number },
  UpdatedTitleInput: { value: Schema.String },
  ClickedRename: {},
  SucceededRenameCard: { opId: Schema.Number, title: Schema.String },
  FailedRenameCard: { opId: Schema.Number, message: Schema.String },
  ClickedArchive: {},
  SucceededArchiveCard: { opId: Schema.Number },
  FailedArchiveCard: { opId: Schema.Number, message: Schema.String },
  // the checklist
  SucceededFetchChecklist: { cardId: Schema.Number, req: Schema.Number, epoch: Schema.Number, items: Schema.Array(Item) },
  FailedFetchChecklist: { cardId: Schema.Number, req: Schema.Number, message: Schema.String },
  ClickedToggle: { itemId: Schema.Number },
  SucceededToggleItem: { opId: Schema.Number, done: Schema.Boolean },
  FailedToggleItem: { opId: Schema.Number, message: Schema.String },
  UpdatedItemInput: { value: Schema.String },
  ClickedAddItem: {},
  SucceededAddItem: { opId: Schema.Number, item: Item },
  FailedAddItem: { opId: Schema.Number, message: Schema.String }
})
type BoardMessage = typeof BoardMessage.Type

// ---------------------------------------------------------------------------
// Commands

class FetchCards extends Command.Service<FetchCards>()("board/FetchCards", {
  args: { column: Column, req: Schema.Number, epoch: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ column, req, epoch }) =>
      api.fetchCards(column).pipe(Effect.match({
        onSuccess: (cards) => BoardMessage.SucceededFetchCards({ column, req, epoch, cards }),
        onFailure: (message) => BoardMessage.FailedFetchCards({ column, req, message })
      }))
  }))
}

class MoveCard extends Command.Service<MoveCard>()("board/MoveCard", {
  args: { opId: Schema.Number, cardId: Schema.Number, column: Column, index: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, cardId, column, index }) =>
      api.moveCard(cardId, column, index).pipe(Effect.match({
        onSuccess: (moved) => BoardMessage.SucceededMoveCard({ opId, column: moved.column, index: moved.index }),
        onFailure: (message) => BoardMessage.FailedMoveCard({ opId, message })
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
        onFailure: (message) => BoardMessage.FailedAddCard({ opId, message })
      }))
  }))
}

class RenameCard extends Command.Service<RenameCard>()("board/RenameCard", {
  args: { opId: Schema.Number, cardId: Schema.Number, title: Schema.String },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, cardId, title }) =>
      api.renameCard(cardId, title).pipe(Effect.match({
        onSuccess: (card) => BoardMessage.SucceededRenameCard({ opId, title: card.title }),
        onFailure: (message) => BoardMessage.FailedRenameCard({ opId, message })
      }))
  }))
}

class ArchiveCard extends Command.Service<ArchiveCard>()("board/ArchiveCard", {
  args: { opId: Schema.Number, cardId: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ opId, cardId }) =>
      api.archiveCard(cardId).pipe(Effect.match({
        onSuccess: () => BoardMessage.SucceededArchiveCard({ opId }),
        onFailure: (message) => BoardMessage.FailedArchiveCard({ opId, message })
      }))
  }))
}

class FetchChecklist extends Command.Service<FetchChecklist>()("board/FetchChecklist", {
  args: { cardId: Schema.Number, req: Schema.Number, epoch: Schema.Number },
  success: BoardMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* BoardApi
    return ({ cardId, req, epoch }) =>
      api.fetchChecklist(cardId).pipe(Effect.match({
        onSuccess: (items) => BoardMessage.SucceededFetchChecklist({ cardId, req, epoch, items }),
        onFailure: (message) => BoardMessage.FailedFetchChecklist({ cardId, req, message })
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
        onFailure: (message) => BoardMessage.FailedToggleItem({ opId, message })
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
        onFailure: (message) => BoardMessage.FailedAddItem({ opId, message })
      }))
  }))
}

export const BoardCommandsLayer = Layer.mergeAll(
  FetchCards.layer,
  MoveCard.layer,
  AddCard.layer,
  RenameCard.layer,
  ArchiveCard.layer,
  FetchChecklist.layer,
  ToggleItem.layer,
  AddItem.layer
)

type BoardCommand =
  | ReturnType<typeof FetchCards.make>
  | ReturnType<typeof FetchChecklist.make>

// ---------------------------------------------------------------------------
// Settling writes

/**
 * After a write settles: fold what is confirmed into the server's data and,
 * once no write is out, ask the server again for everything on screen, since
 * other people change the board too.
 */
const settle = (model: BoardModel): { model: BoardModel; commands: Array<BoardCommand> } => {
  let m = collapse({ ...model, dirty: true })
  const commands: Array<BoardCommand> = []
  if (m.ops.length > 0) return { model: m, commands }
  const req = { ...m.req }
  for (const column of COLUMNS) {
    if (m.cols[column]._tag !== "Ready") continue
    req[column] = req[column] + 1
    commands.push(FetchCards.make({ column, req: req[column], epoch: m.epoch }))
  }
  let clReq = m.clReq
  if (m.checklist._tag === "Ready") {
    clReq = clReq + 1
    commands.push(FetchChecklist.make({ cardId: m.checklist.cardId, req: clReq, epoch: m.epoch }))
  }
  m = { ...m, req, clReq, dirty: false }
  return { model: m, commands }
}

const trimmed = (text: string) => text.trim()

const BoardDef = Html.component({
  name: "Board",
  model: BoardModel,
  message: BoardMessage
})

export const BoardNoDeps = BoardDef.make({
  init: ($) =>
    $.set({
      cols: { todo: ColState.Loading(), doing: ColState.Loading(), done: ColState.Loading() },
      req: { todo: 1, doing: 1, done: 1 },
      ops: [],
      nextOp: 1,
      epoch: 0,
      dirty: false,
      newCard: "",
      titleInput: "",
      itemInput: "",
      moveError: null,
      addError: null,
      archiveError: null,
      renameError: null,
      itemError: null,
      selected: null,
      checklist: Checklist.None(),
      clReq: 0,
      itemBase: []
    }).run(
      FetchCards.make({ column: "todo", req: 1, epoch: 0 }),
      FetchCards.make({ column: "doing", req: 1, epoch: 0 }),
      FetchCards.make({ column: "done", req: 1, epoch: 0 })
    ),
  update: {
    // -- columns -----------------------------------------------------------
    SucceededFetchCards: ($, { column, req, epoch, cards }) => {
      const m = $.model
      if (req !== m.req[column]) return m
      // A refresh asked before a write was accepted may not hold that write.
      if (m.cols[column]._tag === "Ready" && epoch !== m.epoch) return m
      return $.set({ ...m, cols: { ...m.cols, [column]: ColState.Ready({ cards }) } })
    },
    FailedFetchCards: ($, { column, req, message }) => {
      const m = $.model
      if (req !== m.req[column]) return m
      // A refresh that fails keeps what is on screen.
      if (m.cols[column]._tag === "Ready") return m
      return $.set({ ...m, cols: { ...m.cols, [column]: ColState.Failed({ message }) } })
    },
    ClickedRetry: ($, { column }) => {
      const m = $.model
      if (m.cols[column]._tag !== "Failed") return m
      const req = m.req[column] + 1
      return $.set({ ...m, cols: { ...m.cols, [column]: ColState.Loading() }, req: { ...m.req, [column]: req } })
        .run(FetchCards.make({ column, req, epoch: m.epoch }))
    },

    // -- moving ------------------------------------------------------------
    ClickedMove: ($, { cardId, direction }) => {
      const m = $.model
      const s = shown(m)
      const target = moveTarget(s, cardId, direction)
      if (target === null) return m
      const opId = m.nextOp
      return $.set({
        ...m,
        nextOp: opId + 1,
        moveError: null,
        ops: [...m.ops, Op.Move({ opId, confirmed: false, cardId, to: target.column, index: target.index })]
      }).run(MoveCard.make({ opId, cardId, column: target.column, index: target.index }))
    },
    SucceededMoveCard: ($, { opId, column, index }) => {
      const m = $.model
      const op = findOp(m, opId)
      if (op === undefined || op._tag !== "Move") return m
      const to = (COLUMNS as ReadonlyArray<string>).includes(column) ? (column as Column) : op.to
      const next = settle(replaceOp({ ...m, epoch: m.epoch + 1 }, opId, () => ({ ...op, confirmed: true, to, index })))
      return $.set(next.model).run(...next.commands)
    },
    FailedMoveCard: ($, { opId, message }) => {
      const m = $.model
      if (findOp(m, opId) === undefined) return m
      const next = settle({ ...dropOp(m, opId), moveError: message })
      return $.set(next.model).run(...next.commands)
    },

    // -- adding --------------------------------------------------------------
    UpdatedNewCard: ($, { value }) => $.evolve({ newCard: value }),
    ClickedAddCard: ($) => {
      const m = $.model
      const title = trimmed(m.newCard)
      if (title === "" || m.cols.todo._tag !== "Ready") return m
      const opId = m.nextOp
      return $.set({
        ...m,
        nextOp: opId + 1,
        newCard: "",
        addError: null,
        ops: [...m.ops, Op.Add({ opId, confirmed: false, title, cardId: null })]
      }).run(AddCard.make({ opId, title }))
    },
    SucceededAddCard: ($, { opId, id, title }) => {
      const m = $.model
      const op = findOp(m, opId)
      if (op === undefined || op._tag !== "Add") return m
      const next = settle(replaceOp({ ...m, epoch: m.epoch + 1 }, opId, () => ({ ...op, confirmed: true, cardId: id, title })))
      return $.set(next.model).run(...next.commands)
    },
    FailedAddCard: ($, { opId, message }) => {
      const m = $.model
      if (findOp(m, opId) === undefined) return m
      const next = settle({ ...dropOp(m, opId), addError: message })
      return $.set(next.model).run(...next.commands)
    },

    // -- the detail ------------------------------------------------------------
    ClickedCard: ($, { cardId }) => {
      const m = $.model
      if (m.selected === cardId) return m
      const clReq = m.clReq + 1
      return $.set({
        ...m,
        selected: cardId,
        titleInput: "",
        itemInput: "",
        renameError: null,
        itemError: null,
        checklist: Checklist.Loading({ cardId }),
        clReq
      }).run(FetchChecklist.make({ cardId, req: clReq, epoch: m.epoch }))
    },
    UpdatedTitleInput: ($, { value }) => $.evolve({ titleInput: value }),
    ClickedRename: ($) => {
      const m = $.model
      const title = trimmed(m.titleInput)
      const cardId = selectedId(m)
      if (title === "" || cardId === null) return m
      const opId = m.nextOp
      return $.set({
        ...m,
        nextOp: opId + 1,
        renameError: null,
        ops: [...m.ops, Op.Rename({ opId, confirmed: false, cardId, title })]
      }).run(RenameCard.make({ opId, cardId, title }))
    },
    SucceededRenameCard: ($, { opId, title }) => {
      const m = $.model
      const op = findOp(m, opId)
      if (op === undefined || op._tag !== "Rename") return m
      const next = settle(replaceOp({ ...m, epoch: m.epoch + 1 }, opId, () => ({ ...op, confirmed: true, title })))
      return $.set(next.model).run(...next.commands)
    },
    FailedRenameCard: ($, { opId, message }) => {
      const m = $.model
      const op = findOp(m, opId)
      if (op === undefined || op._tag !== "Rename") return m
      const next = settle({
        ...dropOp(m, opId),
        renameError: m.selected === op.cardId ? message : m.renameError
      })
      return $.set(next.model).run(...next.commands)
    },
    ClickedArchive: ($) => {
      const m = $.model
      const cardId = selectedId(m)
      if (cardId === null) return m
      const opId = m.nextOp
      return $.set({
        ...m,
        nextOp: opId + 1,
        selected: null,
        checklist: Checklist.None(),
        titleInput: "",
        itemInput: "",
        renameError: null,
        itemError: null,
        archiveError: null,
        ops: [...m.ops, Op.Archive({ opId, confirmed: false, cardId })]
      }).run(ArchiveCard.make({ opId, cardId }))
    },
    SucceededArchiveCard: ($, { opId }) => {
      const m = $.model
      const op = findOp(m, opId)
      if (op === undefined) return m
      const next = settle(replaceOp({ ...m, epoch: m.epoch + 1 }, opId, (o) => ({ ...o, confirmed: true })))
      return $.set(next.model).run(...next.commands)
    },
    FailedArchiveCard: ($, { opId, message }) => {
      const m = $.model
      if (findOp(m, opId) === undefined) return m
      const next = settle({ ...dropOp(m, opId), archiveError: message })
      return $.set(next.model).run(...next.commands)
    },

    // -- the checklist -----------------------------------------------------
    SucceededFetchChecklist: ($, { cardId, req, epoch, items }) => {
      const m = $.model
      if (req !== m.clReq || m.checklist._tag === "None" || m.checklist.cardId !== cardId) return m
      if (m.checklist._tag === "Ready" && epoch !== m.epoch) return m
      return $.set({
        ...m,
        checklist: Checklist.Ready({ cardId, items }),
        itemBase: withItems(m.itemBase, cardId, items)
      })
    },
    FailedFetchChecklist: ($, { cardId, req, message }) => {
      const m = $.model
      if (req !== m.clReq || m.checklist._tag !== "Loading" || m.checklist.cardId !== cardId) return m
      return $.set({ ...m, checklist: Checklist.Failed({ cardId, message }) })
    },
    ClickedToggle: ($, { itemId }) => {
      const m = $.model
      const cardId = selectedId(m)
      const s = shown(m)
      if (cardId === null || s.checklist === null || s.checklist.cardId !== cardId) return m
      const item = s.checklist.items.find((i) => i.id === itemId)
      if (item === undefined) return m
      const done = !item.done
      const opId = m.nextOp
      return $.set({
        ...m,
        nextOp: opId + 1,
        itemError: null,
        ops: [...m.ops, Op.Toggle({ opId, confirmed: false, cardId, itemId, done, from: item.done })]
      }).run(ToggleItem.make({ opId, cardId, itemId, done }))
    },
    SucceededToggleItem: ($, { opId, done }) => {
      const m = $.model
      const op = findOp(m, opId)
      if (op === undefined || op._tag !== "Toggle") return m
      const next = settle(replaceOp({ ...m, epoch: m.epoch + 1 }, opId, () => ({ ...op, confirmed: true, done })))
      return $.set(next.model).run(...next.commands)
    },
    FailedToggleItem: ($, { opId, message }) => {
      const m = $.model
      const op = findOp(m, opId)
      if (op === undefined || op._tag !== "Toggle") return m
      const next = settle({ ...dropOp(m, opId), itemError: m.selected === op.cardId ? message : m.itemError })
      return $.set(next.model).run(...next.commands)
    },
    UpdatedItemInput: ($, { value }) => $.evolve({ itemInput: value }),
    ClickedAddItem: ($) => {
      const m = $.model
      const text = trimmed(m.itemInput)
      const cardId = selectedId(m)
      if (text === "" || cardId === null) return m
      if (m.checklist._tag !== "Ready" || m.checklist.cardId !== cardId) return m
      const opId = m.nextOp
      return $.set({
        ...m,
        nextOp: opId + 1,
        itemInput: "",
        itemError: null,
        ops: [...m.ops, Op.AddItem({ opId, confirmed: false, cardId, text, item: null })]
      }).run(AddItem.make({ opId, cardId, text }))
    },
    SucceededAddItem: ($, { opId, item }) => {
      const m = $.model
      const op = findOp(m, opId)
      if (op === undefined || op._tag !== "AddItem") return m
      const next = settle(replaceOp({ ...m, epoch: m.epoch + 1 }, opId, () => ({ ...op, confirmed: true, item })))
      return $.set(next.model).run(...next.commands)
    },
    FailedAddItem: ($, { opId, message }) => {
      const m = $.model
      const op = findOp(m, opId)
      if (op === undefined || op._tag !== "AddItem") return m
      const next = settle({ ...dropOp(m, opId), itemError: m.selected === op.cardId ? message : m.itemError })
      return $.set(next.model).run(...next.commands)
    }
  },
  view: (h, model) => {
    const s = shown(model)
    const doingCount = s.cols.doing?.length ?? null
    const wipFull = doingCount === null || doingCount >= WIP_LIMIT
    const selected = model.selected === null ? null : locate(s, model.selected)

    const cardRow = (column: Column, rows: ReadonlyArray<Row>, index: number) => {
      const row = rows[index]!
      if (row.id === null) {
        return h.li.key(row.key).class("row", "adding").children(
          h.div.attr("data-testid", "card").class("card").children(`${row.title} (adding…)`)
        )
      }
      const id = row.id
      const colIndex = COLUMNS.indexOf(column)
      const left = colIndex > 0 ? COLUMNS[colIndex - 1]! : null
      const right = colIndex < COLUMNS.length - 1 ? COLUMNS[colIndex + 1]! : null
      const hasBelow = index + 1 < rows.length && rows[index + 1]!.id !== null
      const blocked = (to: Column | null) =>
        to === null || s.cols[to] === null || (to === "doing" && wipFull)
      const button = (direction: Direction, label: string, disabled: boolean) =>
        h.button
          .attrs({ type: "button", "data-testid": direction, "aria-label": `Move ${row.title} ${direction}` })
          .disabled(disabled)
          .on("click", BoardMessage.ClickedMove({ cardId: id, direction }))
          .children(label)
      return h.li.key(row.key).class("row", model.selected === id && "selected").children(
        h.div
          .attrs({ "data-testid": "card", role: "button", tabindex: "0", "aria-pressed": `${model.selected === id}` })
          .class("card")
          .on("click", BoardMessage.ClickedCard({ cardId: id }))
          .on("keydown", ({ key }) =>
            key === "Enter" || key === " " ? BoardMessage.ClickedCard({ cardId: id }) : undefined, { preventDefault: true })
          .children(`#${id} ${row.title} · ${row.done}/${row.total}`),
        h.div.class("moves").children(
          left !== null && button("left", "←", blocked(left)),
          right !== null && button("right", "→", blocked(right)),
          index > 0 && button("up", "↑", false),
          hasBelow && button("down", "↓", false)
        )
      )
    }

    const columnView = (column: Column) => {
      const state = model.cols[column]
      const rows = s.cols[column]
      const name = COLUMN_NAMES[column]
      return h.section.key(column).attr("data-testid", `col-${column}`).class("column").children(
        h.h2.attr("data-testid", `head-${column}`).children(rows === null ? name : `${name} (${rows.length})`),
        state._tag === "Loading" && h.p.class("muted").attr("aria-live", "polite").children("loading"),
        state._tag === "Failed" && h.div.attr("role", "alert").children(
          h.p.children(`error: ${state.message}`),
          h.button
            .attrs({ type: "button", "data-testid": `retry-${column}` })
            .on("click", BoardMessage.ClickedRetry({ column }))
            .children("Retry")
        ),
        rows !== null && h.ul.class("cards").children(rows.map((_, index) => cardRow(column, rows, index))),
        column === "todo" && h.form.class("add-card").on("submit", BoardMessage.ClickedAddCard()).children(
          h.input
            .attrs({ "data-testid": "new-card", "aria-label": "New card title", placeholder: "New card", maxlength: "200" })
            .value(model.newCard)
            .on("input", ({ value }) => BoardMessage.UpdatedNewCard({ value })),
          h.button
            .attrs({ type: "submit", "data-testid": "add-card" })
            .disabled(rows === null)
            .children("Add")
        )
      )
    }

    const detail = () => {
      if (model.selected === null || selected === null || selected.row.id === null) {
        return h.p.class("muted").children("select a card")
      }
      const cardId = selected.row.id
      const checklist = s.checklist !== null && s.checklist.cardId === cardId ? s.checklist : null
      const doneCount = checklist?.items.filter((item) => item.done).length ?? 0
      return h.div.children(
        h.h2.attr("data-testid", "detail-title").children(`#${cardId} ${selected.row.title}`),
        h.p.attr("data-testid", "detail-column").children(`in ${COLUMN_NAMES[selected.column]}`),
        h.form.class("inline").on("submit", BoardMessage.ClickedRename()).children(
          h.input
            .attrs({ "data-testid": "title-input", "aria-label": "New title", placeholder: "New title", maxlength: "200" })
            .value(model.titleInput)
            .on("input", ({ value }) => BoardMessage.UpdatedTitleInput({ value })),
          h.button.attrs({ type: "submit", "data-testid": "rename" }).children("Rename")
        ),
        model.renameError !== null &&
          h.p.attrs({ role: "alert", "data-testid": "rename-error" }).class("error").children(`rename error: ${model.renameError}`),
        h.button
          .attrs({ type: "button", "data-testid": "archive" })
          .on("click", BoardMessage.ClickedArchive())
          .children("Archive"),
        h.h3("Checklist"),
        h.div.attr("data-testid", "checklist").children(
          Checklist.match(model.checklist, {
            None: () => null,
            Loading: () => h.p.class("muted").children("loading checklist"),
            Failed: ({ message }) => h.p.attr("role", "alert").class("error").children(`checklist error: ${message}`),
            Ready: () =>
              h.ul.class("items").children(
                (checklist?.items ?? []).map((item) =>
                  h.li.key(item.key).class("row").children(
                    h.span
                      .attr("data-testid", "item")
                      .children(`[${item.done ? "x" : " "}] ${item.text}${item.id === null ? " (adding…)" : ""}`),
                    item.id !== null &&
                      h.button
                        .attrs({ type: "button", "data-testid": "toggle", "aria-pressed": `${item.done}` })
                        .on("click", BoardMessage.ClickedToggle({ itemId: item.id }))
                        .children("Toggle")
                  )
                )
              )
          })
        ),
        checklist !== null &&
          h.p.attr("data-testid", "progress").children(`${doneCount}/${checklist.items.length} done`),
        model.itemError !== null &&
          h.p.attrs({ role: "alert", "data-testid": "item-error" }).class("error").children(`item error: ${model.itemError}`),
        h.form.class("inline").on("submit", BoardMessage.ClickedAddItem()).children(
          h.input
            .attrs({ "data-testid": "item-input", "aria-label": "New checklist item", placeholder: "New item", maxlength: "200" })
            .value(model.itemInput)
            .on("input", ({ value }) => BoardMessage.UpdatedItemInput({ value })),
          h.button
            .attrs({ type: "submit", "data-testid": "add-item" })
            .disabled(checklist === null)
            .children("Add item")
        )
      )
    }

    return h.div.class("board-page").children(
      h.div.class("errors").children(
        model.moveError !== null &&
          h.p.attrs({ role: "alert", "data-testid": "move-error" }).class("error").children(`move error: ${model.moveError}`),
        model.addError !== null &&
          h.p.attrs({ role: "alert", "data-testid": "add-error" }).class("error").children(`add error: ${model.addError}`),
        model.archiveError !== null &&
          h.p.attrs({ role: "alert", "data-testid": "archive-error" }).class("error").children(`archive error: ${model.archiveError}`)
      ),
      h.div.class("board").children(
        h.div.class("columns").children(COLUMNS.map(columnView)),
        h.aside.attrs({ "data-testid": "detail", "aria-label": "Card detail" }).class("detail").children(detail())
      )
    )
  }
})

/** The selected card's id, while it is on the board as shown. */
const selectedId = (m: BoardModel): number | null => {
  if (m.selected === null) return null
  return locate(shown(m), m.selected) === null ? null : m.selected
}

/** Where a move button sends a card, or null when it has nowhere to go. */
const moveTarget = (
  s: ReturnType<typeof shown>,
  cardId: number,
  direction: Direction
): { column: Column; index: number } | null => {
  const at = locate(s, cardId)
  if (at === null) return null
  const rows = s.cols[at.column]!
  switch (direction) {
    case "up":
      return at.index > 0 ? { column: at.column, index: at.index - 1 } : null
    case "down":
      return at.index + 1 < rows.length && rows[at.index + 1]!.id !== null
        ? { column: at.column, index: at.index + 1 }
        : null
    case "left":
    case "right": {
      const colIndex = COLUMNS.indexOf(at.column) + (direction === "left" ? -1 : 1)
      const to = COLUMNS[colIndex]
      if (to === undefined) return null
      const target = s.cols[to]
      if (target === null) return null
      if (to === "doing" && target.length >= WIP_LIMIT) return null
      return { column: to, index: realCount(target) }
    }
  }
}

export const Board = BoardNoDeps.pipe(
  Component.provide(BoardCommandsLayer.pipe(Layer.provide(BoardApi.layer)))
)
