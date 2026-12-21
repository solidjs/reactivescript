import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { reasonOf } from "./reason.ts"

const Column = Schema.Literals(["todo", "doing", "done"])
type Column = typeof Column.Type
const ORDER: ReadonlyArray<Column> = ["todo", "doing", "done"]
const LABEL: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" }
const DOING_LIMIT = 3

const Direction = Schema.Literals(["left", "right", "up", "down"])
type Direction = typeof Direction.Type
const DIRECTIONS: ReadonlyArray<Direction> = ["left", "right", "up", "down"]

const ApiCard = Schema.Struct({ id: Schema.Number, title: Schema.String, done: Schema.Number, total: Schema.Number })
const ApiItem = Schema.Struct({ id: Schema.Number, text: Schema.String, done: Schema.Boolean })

// Cards and items carry a `key` that never changes, so a row keeps its identity
// while it is added (no id yet) and after the server answers.
const CardRow = Schema.Struct({
  key: Schema.String,
  id: Schema.NullOr(Schema.Number),
  title: Schema.String,
  done: Schema.Number,
  total: Schema.Number
})
type CardRow = typeof CardRow.Type

const ColumnState = Schema.Struct({
  status: Schema.Literals(["loading", "failed", "ready"]),
  error: Schema.String,
  cards: Schema.Array(CardRow)
})
type ColumnState = typeof ColumnState.Type

const Columns = Schema.Struct({ todo: ColumnState, doing: ColumnState, done: ColumnState })
type Columns = typeof Columns.Type

const ItemRow = Schema.Struct({
  key: Schema.String,
  id: Schema.NullOr(Schema.Number),
  text: Schema.String,
  done: Schema.Boolean
})
type ItemRow = typeof ItemRow.Type

const Checklist = Schema.Struct({
  status: Schema.Literals(["idle", "loading", "failed", "ready"]),
  error: Schema.String,
  items: Schema.Array(ItemRow)
})

const BoardModel = Schema.Struct({
  columns: Columns,
  selectedId: Schema.NullOr(Schema.Number),
  checklist: Checklist,
  seq: Schema.Number,
  newTitle: Schema.String,
  titleDraft: Schema.String,
  itemDraft: Schema.String,
  moveError: Schema.NullOr(Schema.String),
  addError: Schema.NullOr(Schema.String),
  renameError: Schema.NullOr(Schema.String),
  itemError: Schema.NullOr(Schema.String),
  archiveError: Schema.NullOr(Schema.String)
})
type BoardState = typeof BoardModel.Type

const BoardMessage = UiSchema.TaggedEnum({
  LoadedColumn: { column: Column, cards: Schema.Array(ApiCard) },
  FailedLoadColumn: { column: Column, reason: Schema.String },
  ClickedRetryColumn: { column: Column },
  ClickedCard: { id: Schema.Number },
  ClickedMove: { id: Schema.Number, direction: Direction },
  DeclinedMoveCard: { id: Schema.Number, fromColumn: Column, fromIndex: Schema.Number, reason: Schema.String },
  UpdatedNewTitle: { title: Schema.String },
  AcceptedWrite: {},
  ClickedAddCard: {},
  AcceptedAddCard: { key: Schema.String, id: Schema.Number },
  DeclinedAddCard: { key: Schema.String, reason: Schema.String },
  UpdatedTitleDraft: { title: Schema.String },
  ClickedRename: {},
  DeclinedRenameCard: { id: Schema.Number, previous: Schema.String, reason: Schema.String },
  ClickedArchive: {},
  DeclinedArchiveCard: {
    id: Schema.Number,
    rowKey: Schema.String,
    column: Column,
    index: Schema.Number,
    title: Schema.String,
    done: Schema.Number,
    total: Schema.Number,
    reason: Schema.String
  },
  LoadedChecklist: { cardId: Schema.Number, items: Schema.Array(ApiItem) },
  FailedLoadChecklist: { cardId: Schema.Number, reason: Schema.String },
  ClickedToggleItem: { itemId: Schema.Number },
  DeclinedToggleItem: { cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean, reason: Schema.String },
  UpdatedItemDraft: { text: Schema.String },
  ClickedAddItem: {},
  AcceptedAddItem: { cardId: Schema.Number, key: Schema.String, id: Schema.Number },
  DeclinedAddItem: { cardId: Schema.Number, key: Schema.String, reason: Schema.String }
})
type BoardMsg = typeof BoardMessage.Type

// ---- Commands: the I/O. A body that succeeds with nothing to show returns `AcceptedWrite`.

const attempt = <A>(run: () => Promise<A>) => Effect.tryPromise({ try: run, catch: reasonOf })

export class FetchColumn extends Command.Service<FetchColumn>()("board/FetchColumn", {
  args: { column: Column },
  success: BoardMessage,
  mode: "switch",
  group: ["column"]
}) {
  static readonly layer = this.toLayer(({ column }) =>
    attempt(() => Api.fetchCards(column)).pipe(Effect.match({
      onSuccess: (cards) => BoardMessage.LoadedColumn({ column, cards }),
      onFailure: (reason) => BoardMessage.FailedLoadColumn({ column, reason })
    }))
  )
}

export class MoveCard extends Command.Service<MoveCard>()("board/MoveCard", {
  args: { id: Schema.Number, column: Column, index: Schema.Number, fromColumn: Column, fromIndex: Schema.Number },
  success: BoardMessage,
  mode: "queue",
  group: ["id"]
}) {
  static readonly layer = this.toLayer(({ id, column, index, fromColumn, fromIndex }) =>
    attempt(() => Api.moveCard(id, column, index)).pipe(Effect.match({
      onSuccess: () => BoardMessage.AcceptedWrite(),
      onFailure: (reason) => BoardMessage.DeclinedMoveCard({ id, fromColumn, fromIndex, reason })
    }))
  )
}

export class AddCard extends Command.Service<AddCard>()("board/AddCard", {
  args: { column: Column, title: Schema.String, rowKey: Schema.String },
  success: BoardMessage,
  mode: "queue",
  group: ["column"]
}) {
  static readonly layer = this.toLayer(({ column, title, rowKey }) =>
    attempt(() => Api.addCard(column, title)).pipe(Effect.match({
      onSuccess: (card) => BoardMessage.AcceptedAddCard({ key: rowKey, id: card.id }),
      onFailure: (reason) => BoardMessage.DeclinedAddCard({ key: rowKey, reason })
    }))
  )
}

export class RenameCard extends Command.Service<RenameCard>()("board/RenameCard", {
  args: { id: Schema.Number, title: Schema.String, previous: Schema.String },
  success: BoardMessage,
  mode: "queue",
  group: ["id"]
}) {
  static readonly layer = this.toLayer(({ id, title, previous }) =>
    attempt(() => Api.renameCard(id, title)).pipe(Effect.match({
      onSuccess: () => BoardMessage.AcceptedWrite(),
      onFailure: (reason) => BoardMessage.DeclinedRenameCard({ id, previous, reason })
    }))
  )
}

export class ArchiveCard extends Command.Service<ArchiveCard>()("board/ArchiveCard", {
  args: {
    id: Schema.Number,
    rowKey: Schema.String,
    column: Column,
    index: Schema.Number,
    title: Schema.String,
    done: Schema.Number,
    total: Schema.Number
  },
  success: BoardMessage,
  mode: "queue",
  group: ["id"]
}) {
  static readonly layer = this.toLayer(({ id, rowKey, column, index, title, done, total }) =>
    attempt(() => Api.archiveCard(id)).pipe(Effect.match({
      onSuccess: () => BoardMessage.AcceptedWrite(),
      onFailure: (reason) => BoardMessage.DeclinedArchiveCard({ id, rowKey, column, index, title, done, total, reason })
    }))
  )
}

export class LoadChecklist extends Command.Service<LoadChecklist>()("board/LoadChecklist", {
  args: { cardId: Schema.Number },
  success: BoardMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ cardId }) =>
    attempt(() => Api.fetchChecklist(cardId)).pipe(Effect.match({
      onSuccess: (items) => BoardMessage.LoadedChecklist({ cardId, items }),
      onFailure: (reason) => BoardMessage.FailedLoadChecklist({ cardId, reason })
    }))
  )
}

export class ToggleItem extends Command.Service<ToggleItem>()("board/ToggleItem", {
  args: { cardId: Schema.Number, itemId: Schema.Number, done: Schema.Boolean },
  success: BoardMessage,
  mode: "queue",
  group: ["cardId"]
}) {
  static readonly layer = this.toLayer(({ cardId, itemId, done }) =>
    attempt(() => Api.toggleItem(cardId, itemId, done)).pipe(Effect.match({
      onSuccess: () => BoardMessage.AcceptedWrite(),
      onFailure: (reason) => BoardMessage.DeclinedToggleItem({ cardId, itemId, done, reason })
    }))
  )
}

export class AddItem extends Command.Service<AddItem>()("board/AddItem", {
  args: { cardId: Schema.Number, rowKey: Schema.String, text: Schema.String },
  success: BoardMessage,
  mode: "queue",
  group: ["cardId"]
}) {
  static readonly layer = this.toLayer(({ cardId, rowKey, text }) =>
    attempt(() => Api.addItem(cardId, text)).pipe(Effect.match({
      onSuccess: (item) => BoardMessage.AcceptedAddItem({ cardId, key: rowKey, id: item.id }),
      onFailure: (reason) => BoardMessage.DeclinedAddItem({ cardId, key: rowKey, reason })
    }))
  )
}

// ---- Pure helpers on the Model

const loadingColumn: ColumnState = { status: "loading", error: "", cards: [] }
const idleChecklist: typeof Checklist.Type = { status: "idle", error: "", items: [] }

const cardRow = (card: typeof ApiCard.Type): CardRow => ({
  key: `card-${card.id}`,
  id: card.id,
  title: card.title,
  done: card.done,
  total: card.total
})

type Loc = { readonly column: Column; readonly index: number; readonly card: CardRow }

const locate = (s: BoardState, id: number): Loc | undefined => {
  for (const column of ORDER) {
    const cards = s.columns[column].cards
    const index = cards.findIndex((card) => card.id === id)
    if (index >= 0) return { column, index, card: cards[index]! }
  }
  return undefined
}

const cardsIn = (s: BoardState, column: Column): ReadonlyArray<CardRow> => s.columns[column].cards

const setColumn = (s: BoardState, column: Column, state: ColumnState): BoardState => ({
  ...s,
  columns: { ...s.columns, [column]: state }
})

const setCards = (s: BoardState, column: Column, cards: ReadonlyArray<CardRow>): BoardState =>
  setColumn(s, column, { ...s.columns[column], cards })

const updateCards = (
  s: BoardState,
  match: (card: CardRow) => boolean,
  change: (card: CardRow) => CardRow
): BoardState => {
  const each = (cards: ReadonlyArray<CardRow>) => cards.map((card) => (match(card) ? change(card) : card))
  return {
    ...s,
    columns: {
      todo: { ...s.columns.todo, cards: each(s.columns.todo.cards) },
      doing: { ...s.columns.doing, cards: each(s.columns.doing.cards) },
      done: { ...s.columns.done, cards: each(s.columns.done.cards) }
    }
  }
}

const insertAt = <A>(items: ReadonlyArray<A>, index: number, item: A): ReadonlyArray<A> => {
  const at = Math.max(0, Math.min(index, items.length))
  return [...items.slice(0, at), item, ...items.slice(at)]
}

const withoutCard = (s: BoardState, loc: Loc): BoardState =>
  setCards(s, loc.column, cardsIn(s, loc.column).filter((_, i) => i !== loc.index))

const placeCard = (s: BoardState, column: Column, index: number, card: CardRow): BoardState =>
  setCards(s, column, insertAt(cardsIn(s, column), index, card))

const moveCardTo = (s: BoardState, id: number, column: Column, index: number): BoardState => {
  const loc = locate(s, id)
  return loc === undefined ? s : placeCard(withoutCard(s, loc), column, index, loc.card)
}

const neighbour = (column: Column, step: -1 | 1): Column | undefined => {
  const at = ORDER.indexOf(column) + step
  return at >= 0 && at < ORDER.length ? ORDER[at] : undefined
}

type Dest = { readonly column: Column; readonly index: number }

/** Where a move button of card `index` in `column` sends the card, or undefined when it has nowhere to go. */
const destination = (s: BoardState, column: Column, index: number, direction: Direction): Dest | undefined => {
  if (direction === "up") return index > 0 ? { column, index: index - 1 } : undefined
  if (direction === "down") return index < cardsIn(s, column).length - 1 ? { column, index: index + 1 } : undefined
  const next = neighbour(column, direction === "left" ? -1 : 1)
  return next === undefined ? undefined : { column: next, index: cardsIn(s, next).length }
}

/** A move into another column is refused while that column is not loaded or Doing is at its limit. */
const blocked = (s: BoardState, from: Column, to: Dest): boolean =>
  to.column !== from &&
  (s.columns[to.column].status !== "ready" || (to.column === "doing" && cardsIn(s, "doing").length >= DOING_LIMIT))

const select = (s: BoardState, id: number): BoardState => ({
  ...s,
  selectedId: id,
  titleDraft: "",
  itemDraft: "",
  checklist: { status: "loading", error: "", items: [] },
  renameError: null,
  itemError: null
})

const withChecklistItems = (s: BoardState, items: ReadonlyArray<ItemRow>): BoardState => ({
  ...s,
  checklist: { ...s.checklist, items }
})

// ---- The board

export const Board = Html.component({
  name: "Board",
  model: BoardModel,
  message: BoardMessage
}).make({
  init: ($) =>
    $.set({
      columns: { todo: loadingColumn, doing: loadingColumn, done: loadingColumn },
      selectedId: null,
      checklist: idleChecklist,
      seq: 0,
      newTitle: "",
      titleDraft: "",
      itemDraft: "",
      moveError: null,
      addError: null,
      renameError: null,
      itemError: null,
      archiveError: null
    }).run(
      FetchColumn.make({ column: "todo" }),
      FetchColumn.make({ column: "doing" }),
      FetchColumn.make({ column: "done" })
    ),
  update: {
    LoadedColumn: ($, { column, cards }) =>
      $.set(setColumn($.model, column, { status: "ready", error: "", cards: cards.map(cardRow) })),
    FailedLoadColumn: ($, { column, reason }) =>
      $.set(setColumn($.model, column, { status: "failed", error: reason, cards: [] })),
    ClickedRetryColumn: ($, { column }) =>
      $.set(setColumn($.model, column, loadingColumn)).run(FetchColumn.make({ column })),

    ClickedCard: ($, { id }) => {
      if (id === $.model.selectedId) return $.model
      return $.set(select($.model, id)).run(LoadChecklist.make({ cardId: id }))
    },

    ClickedMove: ($, { id, direction }) => {
      const s = $.model
      const loc = locate(s, id)
      if (loc === undefined) return s
      const dest = destination(s, loc.column, loc.index, direction)
      if (dest === undefined || blocked(s, loc.column, dest)) return s
      return $.set({ ...moveCardTo(s, id, dest.column, dest.index), moveError: null }).run(
        MoveCard.make({ id, column: dest.column, index: dest.index, fromColumn: loc.column, fromIndex: loc.index })
      )
    },
    DeclinedMoveCard: ($, { id, fromColumn, fromIndex, reason }) =>
      $.set({ ...moveCardTo($.model, id, fromColumn, fromIndex), moveError: `move error: ${reason}` }),

    UpdatedNewTitle: ($, { title }) => $.set({ ...$.model, newTitle: title }),
    AcceptedWrite: ($) => $.model,
    ClickedAddCard: ($) => {
      const s = $.model
      const title = s.newTitle.trim()
      if (title === "" || s.columns.todo.status !== "ready") return s
      const key = `new-${s.seq}`
      const row: CardRow = { key, id: null, title, done: 0, total: 0 }
      const next: BoardState = {
        ...setCards(s, "todo", [...cardsIn(s, "todo"), row]),
        newTitle: "",
        addError: null,
        seq: s.seq + 1
      }
      return $.set(next).run(AddCard.make({ column: "todo", title, rowKey: key }))
    },
    AcceptedAddCard: ($, { key, id }) =>
      $.set(updateCards($.model, (card) => card.key === key, (card) => ({ ...card, id }))),
    DeclinedAddCard: ($, { key, reason }) => {
      const s = $.model
      return $.set({
        ...setCards(s, "todo", cardsIn(s, "todo").filter((card) => card.key !== key)),
        addError: `add error: ${reason}`
      })
    },

    UpdatedTitleDraft: ($, { title }) => $.set({ ...$.model, titleDraft: title }),
    ClickedRename: ($) => {
      const s = $.model
      const title = s.titleDraft.trim()
      if (title === "" || s.selectedId === null) return s
      const id = s.selectedId
      const loc = locate(s, id)
      if (loc === undefined) return s
      const next: BoardState = {
        ...updateCards(s, (card) => card.id === id, (card) => ({ ...card, title })),
        renameError: null
      }
      return $.set(next).run(RenameCard.make({ id, title, previous: loc.card.title }))
    },
    DeclinedRenameCard: ($, { id, previous, reason }) => {
      const s = $.model
      return $.set({
        ...updateCards(s, (card) => card.id === id, (card) => ({ ...card, title: previous })),
        renameError: s.selectedId === id ? `rename error: ${reason}` : s.renameError
      })
    },

    ClickedArchive: ($) => {
      const s = $.model
      if (s.selectedId === null) return s
      const id = s.selectedId
      const loc = locate(s, id)
      if (loc === undefined) return s
      const next: BoardState = {
        ...withoutCard(s, loc),
        selectedId: null,
        checklist: idleChecklist,
        titleDraft: "",
        itemDraft: "",
        archiveError: null
      }
      return $.set(next).run(ArchiveCard.make({
        id,
        rowKey: loc.card.key,
        column: loc.column,
        index: loc.index,
        title: loc.card.title,
        done: loc.card.done,
        total: loc.card.total
      }))
    },
    DeclinedArchiveCard: ($, { id, rowKey, column, index, title, done, total, reason }) =>
      $.set({
        ...placeCard($.model, column, index, { key: rowKey, id, title, done, total }),
        archiveError: `archive error: ${reason}`
      }),

    LoadedChecklist: ($, { cardId, items }) => {
      if ($.model.selectedId !== cardId) return $.model
      return $.set({
        ...$.model,
        checklist: {
          status: "ready",
          error: "",
          items: items.map((item) => ({ key: `item-${item.id}`, id: item.id, text: item.text, done: item.done }))
        }
      })
    },
    FailedLoadChecklist: ($, { cardId, reason }) => {
      if ($.model.selectedId !== cardId) return $.model
      return $.set({ ...$.model, checklist: { status: "failed", error: reason, items: [] } })
    },

    ClickedToggleItem: ($, { itemId }) => {
      const s = $.model
      if (s.selectedId === null || s.checklist.status !== "ready") return s
      const item = s.checklist.items.find((row) => row.id === itemId)
      if (item === undefined) return s
      const cardId = s.selectedId
      const done = !item.done
      const next: BoardState = {
        ...updateCards(s, (card) => card.id === cardId, (card) => ({ ...card, done: card.done + (done ? 1 : -1) })),
        checklist: {
          ...s.checklist,
          items: s.checklist.items.map((row) => (row.id === itemId ? { ...row, done } : row))
        },
        itemError: null
      }
      return $.set(next).run(ToggleItem.make({ cardId, itemId, done }))
    },
    DeclinedToggleItem: ($, { cardId, itemId, done, reason }) => {
      const s = $.model
      const counted = updateCards(s, (card) => card.id === cardId, (card) => ({ ...card, done: card.done - (done ? 1 : -1) }))
      if (s.selectedId !== cardId) return $.set(counted)
      return $.set({
        ...counted,
        checklist: {
          ...s.checklist,
          items: s.checklist.items.map((row) => (row.id === itemId ? { ...row, done: !done } : row))
        },
        itemError: `item error: ${reason}`
      })
    },

    UpdatedItemDraft: ($, { text }) => $.set({ ...$.model, itemDraft: text }),
    ClickedAddItem: ($) => {
      const s = $.model
      const text = s.itemDraft.trim()
      if (s.selectedId === null || s.checklist.status !== "ready" || text === "") return s
      const cardId = s.selectedId
      const key = `new-${s.seq}`
      const next: BoardState = {
        ...updateCards(s, (card) => card.id === cardId, (card) => ({ ...card, total: card.total + 1 })),
        checklist: {
          ...s.checklist,
          items: [...s.checklist.items, { key, id: null, text, done: false }]
        },
        itemDraft: "",
        itemError: null,
        seq: s.seq + 1
      }
      return $.set(next).run(AddItem.make({ cardId, rowKey: key, text }))
    },
    AcceptedAddItem: ($, { cardId, key, id }) => {
      if ($.model.selectedId !== cardId) return $.model
      return $.set(withChecklistItems($.model, $.model.checklist.items.map((row) =>
        row.key === key ? { ...row, id } : row
      )))
    },
    DeclinedAddItem: ($, { cardId, key, reason }) => {
      const s = $.model
      const counted = updateCards(s, (card) => card.id === cardId, (card) => ({ ...card, total: card.total - 1 }))
      if (s.selectedId !== cardId) return $.set(counted)
      return $.set({
        ...withChecklistItems(counted, s.checklist.items.filter((row) => row.key !== key)),
        itemError: `item error: ${reason}`
      })
    }
  },
  view: (h, model) =>
    h.section.class("board").children(
      h.div.class("columns").children(ORDER.map((column) => ColumnView(h, model, column))),
      model.addError !== null && h.p.attr("data-testid", "add-error").attr("role", "alert").children(model.addError),
      model.moveError !== null && h.p.attr("data-testid", "move-error").attr("role", "alert").children(model.moveError),
      model.archiveError !== null && h.p.attr("data-testid", "archive-error").attr("role", "alert").children(model.archiveError),
      DetailView(h, model)
    )
}).pipe(Component.provide(Layer.mergeAll(
  FetchColumn.layer,
  MoveCard.layer,
  AddCard.layer,
  RenameCard.layer,
  ArchiveCard.layer,
  LoadChecklist.layer,
  ToggleItem.layer,
  AddItem.layer
)))

// ---- Views

const ColumnView = (h: Html.H<BoardMsg>, model: BoardState, column: Column) => {
  const state = model.columns[column]
  const ready = state.status === "ready"
  return h.section.attr("data-testid", `col-${column}`).children(
    h.h2.attr("data-testid", `head-${column}`).children(
      ready ? `${LABEL[column]} (${state.cards.length})` : LABEL[column]
    ),
    state.status === "loading" && h.p.children("loading"),
    state.status === "failed" && h.div.children(
      h.p.attr("role", "alert").children(`error: ${state.error}`),
      h.button.attr("data-testid", `retry-${column}`).on("click", BoardMessage.ClickedRetryColumn({ column })).children("Retry")
    ),
    ready && h.ul.children(state.cards.map((card, index) => CardView(h, model, column, index, card))),
    column === "todo" && h.form.class("add").on("submit", BoardMessage.ClickedAddCard()).children(
      h.input.attr("data-testid", "new-card").attr("aria-label", "New card title")
        .value(model.newTitle)
        .on("input", ({ value }) => BoardMessage.UpdatedNewTitle({ title: value })),
      h.button.attr("data-testid", "add-card").attr("type", "submit")
        .disabled(state.status !== "ready")
        .children("Add card")
    )
  )
}

const CardView = (h: Html.H<BoardMsg>, model: BoardState, column: Column, index: number, card: CardRow) => {
  if (card.id === null) {
    return h.li.key(card.key).children(h.div.attr("data-testid", "card").children(`${card.title} (adding…)`))
  }
  const id = card.id
  const selected = id === model.selectedId
  const moves = DIRECTIONS.map((direction) => {
    const dest = destination(model, column, index, direction)
    if (dest === undefined) return null
    return h.button.attr("data-testid", direction)
      .disabled(blocked(model, column, dest))
      .on("click", BoardMessage.ClickedMove({ id, direction }))
      .children(direction)
  })
  return h.li.key(card.key).children(
    h.button.attr("data-testid", "card")
      .attr("aria-pressed", selected ? "true" : "false")
      .on("click", BoardMessage.ClickedCard({ id }))
      .children(`#${id} ${card.title} · ${card.done}/${card.total}`),
    h.div.class("moves").children(moves)
  )
}

const DetailView = (h: Html.H<BoardMsg>, model: BoardState) => {
  const loc = model.selectedId === null ? undefined : locate(model, model.selectedId)
  if (loc === undefined || loc.card.id === null) {
    return h.section.attr("data-testid", "detail").children(h.p.children("select a card"))
  }
  const card = loc.card
  return h.section.attr("data-testid", "detail").children(
    h.h2.children(`#${card.id} ${card.title}`),
    h.p.children(`in ${LABEL[loc.column]}`),
    h.form.on("submit", BoardMessage.ClickedRename()).children(
      h.input.attr("data-testid", "title-input").attr("aria-label", "New title")
        .value(model.titleDraft)
        .on("input", ({ value }) => BoardMessage.UpdatedTitleDraft({ title: value })),
      h.button.attr("data-testid", "rename").attr("type", "submit").children("Rename")
    ),
    model.renameError !== null && h.p.attr("role", "alert").children(model.renameError),
    h.button.attr("data-testid", "archive").on("click", BoardMessage.ClickedArchive()).children("Archive"),
    ChecklistView(h, model),
    h.form.on("submit", BoardMessage.ClickedAddItem()).children(
      h.input.attr("data-testid", "item-input").attr("aria-label", "New checklist item")
        .value(model.itemDraft)
        .on("input", ({ value }) => BoardMessage.UpdatedItemDraft({ text: value })),
      h.button.attr("data-testid", "add-item").attr("type", "submit").children("Add item")
    ),
    model.itemError !== null && h.p.attr("role", "alert").children(model.itemError)
  )
}

const ChecklistView = (h: Html.H<BoardMsg>, model: BoardState) => {
  const list = model.checklist
  return h.div.attr("data-testid", "checklist").children(
    list.status === "loading" && h.p.children("loading checklist"),
    list.status === "failed" && h.p.attr("role", "alert").children(`checklist error: ${list.error}`),
    list.status === "ready" && h.div.children(
      h.ul.children(list.items.map((item) => {
        const mark = item.done ? "x" : " "
        const adding = item.id === null
        return h.li.key(item.key).children(
          h.span.attr("data-testid", "item").children(`[${mark}] ${item.text}${adding ? " (adding…)" : ""}`),
          item.id !== null && h.button.attr("data-testid", "toggle")
            .on("click", BoardMessage.ClickedToggleItem({ itemId: item.id }))
            .children("toggle")
        )
      })),
      h.p.attr("data-testid", "progress").children(
        `${list.items.filter((item) => item.done).length}/${list.items.length} done`
      )
    )
  )
}
